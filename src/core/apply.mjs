/**
 * Safeguarded batch greeting / application engine for Boss Zhipin.
 *
 * Based on live Stage 4A DOM probe:
 * - Visible primary button: `a.btn.btn-startchat` (with `data-isfriend`, `data-url`)
 * - Already greeted signal: `data-isfriend === 'true' || '1'` or label includes `继续沟通`
 * - Enforces: dry-run preview by default, score threshold, tracker dedup,
 *   daily cap (`safety.json`), 8–15s randomized delay, and immediate circuit-breaker.
 */
import { evalJs, sleep } from './cdp.mjs';
import { loadTracker, markJobStatus } from './tracker.mjs';
import { detectRiskState, getDailyUsage, recordGreetUsage } from './safety.mjs';

const sleepRandom = ([min, max] = [8000, 15000]) => sleep(min + Math.floor(Math.random() * (max - min)));

export function buildDetailUrl(job) {
  const id = typeof job === 'string' ? job : job?.id;
  const base = `https://www.zhipin.com/job_detail/${id}.html`;
  if (!job || typeof job !== 'object') return base;
  const u = new URL(base);
  if (job.lid) u.searchParams.set('lid', job.lid);
  if (job.securityId) u.searchParams.set('securityId', job.securityId);
  return u.href;
}

function normalizeThreshold(scores, minScore) {
  if (!scores.length) return minScore;
  const max = Math.max(...scores);
  // Auto-adapt if caller passed legacy 100-point scores while default minScore is 3.5.
  if (max > 5 && minScore <= 5) return minScore * 20;
  return minScore;
}

/**
 * Pure + local-state dry-run planner: decides which jobs are eligible to greet,
 * deduplicates against tracker.json, enforces minScore and remaining daily quota.
 */
export function planApply({
  jobs = [],
  evaluation = {},
  greetings = {},
  minScore = null,
  limit = 10,
  env = process.env,
  now = Date.now(),
} = {}) {
  const usage = getDailyUsage(env, now);
  const tracker = loadTracker(env);
  const effectiveMinScore = minScore !== null && minScore !== undefined ? Number(minScore) : usage.minScore;
  const numericScores = (jobs || [])
    .map((j) => evaluation?.[j?.id]?.score)
    .filter((v) => typeof v === 'number' && !Number.isNaN(v));
  const threshold = normalizeThreshold(numericScores, effectiveMinScore);

  const candidates = [];
  const skipped = [];
  const seenIds = new Set();

  for (const job of jobs || []) {
    const id = job && job.id ? String(job.id).trim() : '';
    if (!id || seenIds.has(id)) continue;
    seenIds.add(id);

    const tracked = tracker.jobs[id];
    if (tracked && ['applied', 'interview', 'ignored'].includes(tracked.status)) {
      skipped.push({ id, title: job.title || '', company: job.company || '', reason: `本地已标记为 ${tracked.status}` });
      continue;
    }

    const ev = evaluation?.[id] || null;
    const score = typeof ev?.score === 'number' ? ev.score : null;
    if (score !== null && score < threshold) {
      skipped.push({ id, title: job.title || '', company: job.company || '', reason: `评分 ${score} 低于阈值 ${threshold}` });
      continue;
    }

    const greeting = String(greetings?.[id] || ev?.greeting || '').trim();
    candidates.push({
      id,
      title: String(job.title || ''),
      company: String(job.company || ''),
      salary: String(job.salary || job.salaryRaw || ''),
      url: job.url || buildDetailUrl(job),
      lid: job.lid || '',
      securityId: job.securityId || '',
      score,
      greeting,
    });
  }

  candidates.sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
  const requestedLimit = Math.max(1, Math.floor(Number(limit || 10)));
  const maxAllowed = Math.min(requestedLimit, usage.remainingGreets);
  const selected = candidates.slice(0, maxAllowed);
  const deferred = candidates.slice(maxAllowed);

  for (const item of deferred) {
    skipped.push({
      id: item.id,
      title: item.title,
      company: item.company,
      reason: usage.remainingGreets === 0 ? '今日打招呼配额已用完' : `超出本次上限（limit=${maxAllowed}）`,
    });
  }

  return {
    day: usage.day,
    quota: usage,
    threshold,
    selectedCount: selected.length,
    skippedCount: skipped.length,
    selected,
    skipped,
  };
}

export const INSPECT_STARTCHAT_EXPR = `(function () {
  const btns = Array.from(document.querySelectorAll('a.btn.btn-startchat, .btn-startchat'));
  const visible = btns.find((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }) || btns[0] || null;
  const body = (document.body ? document.body.innerText : '').slice(0, 600);
  return {
    href: location.href,
    hasJd: Boolean(document.querySelector('.job-sec-text')),
    found: Boolean(visible),
    label: visible ? (visible.innerText || '').trim() : '',
    isFriend: visible ? String(visible.getAttribute('data-isfriend') || '') : '',
    dataUrl: visible ? String(visible.getAttribute('data-url') || '') : '',
    body,
  };
})()`;

export const CLICK_STARTCHAT_EXPR = `(function () {
  const btns = Array.from(document.querySelectorAll('a.btn.btn-startchat, .btn-startchat'));
  const visible = btns.find((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }) || btns[0];
  if (!visible) return { clicked: false, reason: '未找到立即沟通按钮' };
  visible.click();
  return { clicked: true, label: (visible.innerText || '').trim() };
})()`;

export function buildSendGreetingExpr(text) {
  return `(function () {
    const body = (document.body ? document.body.innerText : '').slice(0, 600);
    const editors = Array.from(document.querySelectorAll('#chat-input, .chat-input [contenteditable="true"], .dialog-wrap [contenteditable="true"], .greet-boss-dialog textarea, .chat-conversation [contenteditable="true"], .chat-conversation textarea, textarea'));
    const editor = editors.find((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    if (!editor) return { sent: false, hasEditor: false, href: location.href, body };
    editor.focus();
    const msg = ${JSON.stringify(String(text || ''))};
    if (editor.tagName === 'TEXTAREA' || editor.tagName === 'INPUT') {
      editor.value = msg;
      editor.dispatchEvent(new Event('input', { bubbles: true }));
    } else {
      editor.textContent = msg;
      editor.dispatchEvent(new Event('input', { bubbles: true }));
    }
    const sendBtns = Array.from(document.querySelectorAll('.btn-send, button.btn-send, .dialog-wrap button, .chat-op button, button, a.btn'));
    const sendBtn = sendBtns.find((el) => {
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      const t = (el.innerText || '').trim();
      return t === '发送' || el.classList.contains('btn-send');
    });
    if (!sendBtn) return { sent: false, hasEditor: true, reason: '找到输入框但未找到发送按钮', href: location.href, body };
    sendBtn.click();
    return { sent: true, hasEditor: true, href: location.href, body };
  })()`;
}

async function defaultInspectDetail(cdp, timeoutMs = 14000) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    try {
      last = await evalJs(cdp, INSPECT_STARTCHAT_EXPR, { timeoutMs: 5000 });
      const risk = detectRiskState(last);
      if (risk.risk) return last;
      if (last.found && last.hasJd) return last;
    } catch {
      // navigation in flight
    }
    await sleep(500);
  }
  return last;
}

/**
 * Execute greetings for an approved candidate list with full safeguards:
 * - Checks daily quota before every item
 * - Skips if DOM reports already greeted (`data-isfriend` / `继续沟通`)
 * - Halts immediately on CAPTCHA / daily limit / login expiry
 * - Updates tracker.json (`applied`) and safety.json daily counter
 */
export async function executeApply({
  cdp,
  candidates = [],
  env = process.env,
  now = () => Date.now(),
  delay = sleepRandom,
  postClickDelay = () => sleep(2500),
  inspectDetail = defaultInspectDetail,
  clickStartChat = (c) => evalJs(c, CLICK_STARTCHAT_EXPR, { timeoutMs: 8000 }),
  sendGreeting = (c, text) => evalJs(c, buildSendGreetingExpr(text), { timeoutMs: 10000 }),
  inspectAfterClick = (c) => evalJs(c, "({ href: location.href, body: (document.body ? document.body.innerText : '').slice(0, 600) })", { timeoutMs: 5000 }),
  onProgress = () => {},
} = {}) {
  const results = [];
  const warnings = [];
  let aborted = false;
  let abortReason = '';
  let greetedCount = 0;

  for (let i = 0; i < candidates.length; i++) {
    const item = candidates[i];
    const tsNow = typeof now === 'function' ? now() : now;
    const usage = getDailyUsage(env, tsNow);
    if (usage.remainingGreets <= 0) {
      aborted = true;
      abortReason = `已达到本地设置的每日打招呼上限（${usage.maxDailyGreets}），已停止`;
      warnings.push(abortReason);
      break;
    }

    const url = buildDetailUrl(item);
    await cdp.send('Page.navigate', { url }, { timeoutMs: 15000 });
    const state = await inspectDetail(cdp);
    const preRisk = detectRiskState(state || {});
    if (preRisk.risk) {
      aborted = true;
      abortReason = preRisk.reason;
      warnings.push(abortReason);
      break;
    }
    if (!state || !state.found) {
      warnings.push(`岗位 ${item.id}（${item.title}）未找到立即沟通按钮，已跳过`);
      results.push({ id: item.id, title: item.title, company: item.company, status: 'skipped', reason: '未找到立即沟通按钮' });
      continue;
    }

    const alreadyFriend =
      state.isFriend === 'true' ||
      state.isFriend === '1' ||
      /继续沟通/.test(state.label || '');
    if (alreadyFriend) {
      markJobStatus([item.id], 'applied', { note: '页面显示已沟通过（继续沟通）', env, now: tsNow });
      results.push({ id: item.id, title: item.title, company: item.company, status: 'already_greeted', reason: '此前已沟通过，已跳过重复打招呼' });
      onProgress({ index: i + 1, total: candidates.length, id: item.id, status: 'already_greeted' });
      continue;
    }

    const clickRes = await clickStartChat(cdp);
    if (!clickRes?.clicked) {
      warnings.push(`岗位 ${item.id} 点击立即沟通失败：${clickRes?.reason || '未知原因'}`);
      results.push({ id: item.id, title: item.title, company: item.company, status: 'failed', reason: clickRes?.reason || '点击失败' });
      continue;
    }

    await postClickDelay();
    const afterState = await inspectAfterClick(cdp).catch(() => ({}));
    const postRisk = detectRiskState(afterState || {});
    if (postRisk.risk) {
      aborted = true;
      abortReason = postRisk.reason;
      warnings.push(abortReason);
      break;
    }

    let customGreetingSent = false;
    if (item.greeting) {
      const sendRes = await sendGreeting(cdp, item.greeting).catch((err) => ({ sent: false, reason: err.message }));
      const sendRisk = detectRiskState(sendRes || {});
      if (sendRisk.risk) {
        aborted = true;
        abortReason = sendRisk.reason;
        warnings.push(abortReason);
        break;
      }
      customGreetingSent = Boolean(sendRes?.sent);
    }

    recordGreetUsage(1, env, tsNow);
    greetedCount++;
    markJobStatus([item.id], 'applied', {
      note: customGreetingSent ? '已自动打招呼并发送定制开场白' : '已点击立即沟通（使用平台默认招呼）',
      env,
      now: tsNow,
    });
    results.push({
      id: item.id,
      title: item.title,
      company: item.company,
      status: customGreetingSent ? 'greeted_custom' : 'greeted_default',
      customGreetingSent,
    });
    onProgress({ index: i + 1, total: candidates.length, id: item.id, status: customGreetingSent ? 'greeted_custom' : 'greeted_default' });

    if (i < candidates.length - 1) {
      await delay();
    }
  }

  return {
    greetedCount,
    totalAttempted: results.length,
    aborted,
    abortReason,
    warnings,
    quota: getDailyUsage(env, typeof now === 'function' ? now() : now),
    results,
  };
}
