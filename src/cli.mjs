#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { findChrome, waitForDevtools } from './core/chrome.mjs';
import { ensureChrome, goto, hasLoginCookie, loginCookieValue, LOGIN_URL, pageRequiresLogin, readCookies, waitForNewLogin } from './core/auth.mjs';
import { dataDir, jobsDir, profileDir, reportsDir } from './core/paths.mjs';
import { readRuntime } from './core/runtime.mjs';
import { openSession } from './core/session.mjs';
import { searchJobs } from './core/search.mjs';
import { resolveCities } from './core/city.mjs';
import { sleep } from './core/cdp.mjs';
import { fetchDetails } from './core/detail.mjs';
import { loadPrefs } from './core/prefs.mjs';
import { applyFilters } from './core/filter.mjs';
import { formatMarketSummary, summarizeMarket } from './core/market.mjs';
import { loadCandidateProfile, saveResume } from './core/resume.mjs';
import { getTrackerStats, importStatuses, listTrackedJobs, loadTracker, markJobStatus, recordSeen } from './core/tracker.mjs';
import { getDailyUsage, updateSafetyConfig } from './core/safety.mjs';
import { executeApply, planApply } from './core/apply.mjs';
import { fetchInbox, readThread, sendChatReply } from './core/chat.mjs';
import { exportReport } from './core/report.mjs';
import { claudeMcpAddCommand, installSkill, mcpConfigSnippet } from './core/setup.mjs';
import { startStdio } from './mcp.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(join(here, '..', 'package.json'), 'utf8'));

export function parseFlags(args) {
  const flags = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith('--')) continue;
    const eq = arg.indexOf('=');
    if (eq !== -1) {
      flags[arg.slice(2, eq)] = arg.slice(eq + 1);
      continue;
    }
    const key = arg.slice(2);
    const next = args[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      flags[key] = next;
      i++;
    } else {
      flags[key] = true;
    }
  }
  return flags;
}

function splitList(value) {
  if (value === undefined || value === null || value === true) return [];
  return String(value)
    .split(/[,，;；]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function toCityEntry(text) {
  return /^\d+$/.test(text) ? { code: text } : { name: text };
}

function timestamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function safeName(value) {
  return String(value).replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40);
}

function table(jobs) {
  const header = ['标题', '薪资', '区域', '公司', 'id'].join('\t');
  const rows = jobs.map((j) => [j.title, j.salaryRaw || j.salary || '-', j.area || j.city || '-', j.company || '-', j.id].join('\t'));
  return [header, ...rows].join('\n');
}

export function readJobs(file) {
  const parsed = JSON.parse(readFileSync(file, 'utf8'));
  if (Array.isArray(parsed)) return parsed;
  if (Array.isArray(parsed.kept)) return parsed.kept;
  if (Array.isArray(parsed.jobs)) return parsed.jobs;
  throw new Error(`无法从 ${file} 读出职位数组`);
}

function readJobsAndEval(file) {
  const parsed = JSON.parse(readFileSync(file, 'utf8'));
  if (Array.isArray(parsed)) return { jobs: parsed, evaluation: {} };
  const jobs = Array.isArray(parsed.kept) ? parsed.kept : Array.isArray(parsed.jobs) ? parsed.jobs : [];
  const evaluation = parsed.evaluation && typeof parsed.evaluation === 'object' ? parsed.evaluation : {};
  return { jobs, evaluation };
}

const MISSING_BROWSER_HINT =
  '未找到 Chrome 或 Edge：请安装 Google Chrome / Microsoft Edge，或用 --chrome <path> / CHROME_PATH 环境变量指定路径。\n';

export const COMMANDS = {
  login: {
    describe: '打开专用 Chrome/Edge 窗口，用你自己的 Boss 直聘账号登录',
    run: async (args, io) => {
      const flags = parseFlags(args);
      const chromePath = flags.chrome || findChrome({ env: io.env });
      if (!chromePath) {
        io.stderr(MISSING_BROWSER_HINT);
        return 2;
      }
      const { port, pid, reused } = await ensureChrome({ chromePath, env: io.env, url: LOGIN_URL });
      io.stdout(
        reused
          ? `复用已运行的专用浏览器（端口 ${port}）\n`
          : `已启动专用浏览器（端口 ${port}，pid ${pid}）\n`,
      );
      if (reused) {
        try {
          await goto(port, LOGIN_URL);
        } catch {
          // window is usable even if navigation fails
        }
      }
      const initial = loginCookieValue(await readCookies(port).catch(() => []));
      const timeoutMinutes = Number(flags.timeout || 5);
      io.stdout(`请在弹出的浏览器窗口完成登录（扫码或手机验证码），最多等待 ${timeoutMinutes} 分钟。\n`);
      const ok = await waitForNewLogin({
        readCookies: () => readCookies(port),
        initial,
        timeoutMs: timeoutMinutes * 60_000,
      });
      if (!ok) {
        io.stderr('等待超时，请重试 `dsh-boss-job login`\n');
        return 1;
      }
      let needsLogin = true;
      for (let i = 0; i < 5 && needsLogin; i++) {
        needsLogin = await pageRequiresLogin(port).catch(() => true);
        if (needsLogin) await new Promise((r) => setTimeout(r, 1500));
      }
      if (needsLogin) {
        io.stderr('检测到新的登录 cookie，但页面仍显示未登录；请重试 `dsh-boss-job login`\n');
        return 1;
      }
      io.stdout(`登录成功，专用 profile：${profileDir(io.env)}\n`);
      return 0;
    },
  },
  search: {
    describe: '搜索职位列表（支持多城市×多关键词与 --only-new 增量去重）',
    run: async (args, io) => {
      const flags = parseFlags(args);
      const queries = splitList(flags.queries || flags.query);
      if (!queries.length) {
        io.stderr('用法：dsh-boss-job search --queries "关键词A,关键词B" --cities "城市A,城市B" [--pages 1] [--only-new] [--json]\n');
        return 1;
      }
      const prefs = loadPrefs(io.env, { warn: (m) => io.stderr(`[warn] ${m}\n`) });
      const cityInputs = splitList(flags.cities || flags.city);
      const cityEntries = cityInputs.length ? cityInputs.map(toCityEntry) : (prefs.cities || []);
      if (!cityEntries.length) {
        io.stderr('未设置城市：先完成偏好访谈（写入 ~/.dsh-boss-job/preferences.json），或用 --cities "城市A,城市B" 指定。\n');
        return 1;
      }
      const pages = Math.min(3, Math.max(1, Number(flags.pages || 1)));
      if (queries.length * cityEntries.length > 12) {
        io.stderr(`组合太多（${queries.length} 个关键词 × ${cityEntries.length} 个城市），请减少到 12 组以内。\n`);
        return 1;
      }
      const chromePath = flags.chrome || findChrome({ env: io.env });
      if (!chromePath) {
        io.stderr(MISSING_BROWSER_HINT);
        return 2;
      }
      const session = await openSession({ chromePath, env: io.env, url: 'https://www.zhipin.com/web/geek/jobs' });
      try {
        const cookies = await readCookies(session.port);
        if (!hasLoginCookie(cookies)) {
          io.stderr('未检测到登录态，请先运行 `dsh-boss-job login`。\n');
          return 3;
        }
        let resolved = [];
        let unknown = [];
        try {
          ({ resolved, unknown } = await resolveCities(session.cdp, io.env, cityEntries));
        } catch (err) {
          io.stderr(`城市列表获取失败：${err.message}\n`);
          return 2;
        }
        if (unknown.length) {
          io.stderr(`无法识别的城市：${unknown.join('、')}。请用中文城市名，或 BOSS 城市 code。\n`);
          if (!resolved.length) return 1;
        }
        const jobs = [];
        const seen = new Set();
        const warnings = [];
        for (let ci = 0; ci < resolved.length; ci++) {
          const city = resolved[ci];
          for (let qi = 0; qi < queries.length; qi++) {
            const query = queries[qi];
            io.stderr(`[search] ${city.name} × ${query}\n`);
            const result = await searchJobs({ cdp: session.cdp, query, city: city.code, pages });
            warnings.push(...result.warnings.map((w) => `${city.name}/${query}: ${w}`));
            for (const job of result.jobs) {
              if (!job.id || seen.has(job.id)) continue;
              seen.add(job.id);
              jobs.push({ ...job, searchQuery: query, searchCity: city.name });
            }
            if (ci !== resolved.length - 1 || qi !== queries.length - 1) {
              await sleep(1200 + Math.floor(Math.random() * 1200));
            }
          }
        }
        for (const warning of warnings) io.stderr(`[warn] ${warning}\n`);
        const tracked = recordSeen(jobs, io.env, { warn: (m) => io.stderr(`[warn] ${m}\n`) });
        const onlyNew = Boolean(flags['only-new'] || flags.onlyNew);
        const outputJobs = onlyNew ? tracked.fresh : tracked.annotated;

        const dir = join(jobsDir(timestamp(), io.env));
        mkdirSync(dir, { recursive: true });
        const suffix = queries.length > 1 ? `-${queries.length}q` : '';
        const file = join(dir, `search-${safeName(queries[0])}${suffix}.json`);
        writeFileSync(file, JSON.stringify(outputJobs, null, 2) + '\n', 'utf8');
        if (flags.json) {
          io.stdout(JSON.stringify(outputJobs) + '\n');
        } else {
          const dedupNote = onlyNew
            ? `（--only-new 过滤掉 ${tracked.seenCount} 条历史已看岗位）`
            : `（其中新发现 ${tracked.freshCount} 条，历史已看 ${tracked.seenCount} 条）`;
          io.stdout(`${table(outputJobs)}\n共 ${outputJobs.length} 条${dedupNote}，已保存到 ${file}\n`);
        }
        return outputJobs.length ? 0 : 4;
      } catch (err) {
        if (err && err.name === 'LoginRequiredError') {
          io.stderr(`${err.message}\n`);
          return 3;
        }
        throw err;
      } finally {
        session.cdp.close();
      }
    },
  },
  market: {
    describe: '对已抓取的岗位 JSON 做离线行情统计（薪资中位数、经验/学历门槛、风险信号）',
    run: async (args, io) => {
      const flags = parseFlags(args);
      const inputFile = flags.input || flags.in;
      if (!inputFile) {
        io.stderr('用法：dsh-boss-job market --input <search.json|details.json> [--json]\n');
        return 1;
      }
      const jobs = readJobs(String(inputFile));
      const summary = summarizeMarket(jobs);
      if (flags.json) {
        io.stdout(JSON.stringify(summary, null, 2) + '\n');
      } else {
        io.stdout(formatMarketSummary(summary) + '\n');
      }
      return 0;
    },
  },
  resume: {
    describe: '查看或导入本地简历（resume.md）与候选人问答底稿（qa.json）',
    run: async (args, io) => {
      const flags = parseFlags(args);
      const sub = args[0] && !args[0].startsWith('--') ? args[0] : 'show';
      if (sub === 'import' || flags.file) {
        const src = flags.file ? String(flags.file) : '';
        if (!src) {
          io.stderr('用法：dsh-boss-job resume import --file <resume.md|txt>\n');
          return 1;
        }
        const content = readFileSync(src, 'utf8');
        const saved = saveResume(content, io.env);
        io.stdout(`简历已导入本地（${content.length} 字）：${saved}\n`);
        return 0;
      }
      const profile = loadCandidateProfile(io.env, { warn: (m) => io.stderr(`[warn] ${m}\n`) });
      if (flags.json) {
        io.stdout(JSON.stringify(profile, null, 2) + '\n');
        return 0;
      }
      io.stdout(`本地简历：${profile.hasResume ? `已配置（${profile.resumeChars} 字，${profile.resumeFile}）` : '未配置（可用 resume import --file <path> 导入）'}\n`);
      io.stdout(`问答底稿：${profile.hasQa ? profile.qaFile : '未配置（可在 AI 访谈中通过 boss_resume_set 写入）'}\n`);
      return 0;
    },
  },
  track: {
    describe: '查看或更新岗位追踪状态（seen/applied/ignored/interview，支持导入 HTML 状态 JSON）',
    run: async (args, io) => {
      const flags = parseFlags(args);
      if (flags.import) {
        const payload = JSON.parse(readFileSync(String(flags.import), 'utf8'));
        const res = importStatuses(payload, { env: io.env, warn: (m) => io.stderr(`[warn] ${m}\n`) });
        if (flags.json) {
          io.stdout(JSON.stringify(res) + '\n');
        } else {
          io.stdout(`已同步 ${res.updatedCount} 条状态（跳过 ${res.skippedCount} 条），写入 ${res.file}\n`);
        }
        return 0;
      }
      if (flags.ids && flags.status) {
        const ids = splitList(flags.ids);
        const res = markJobStatus(ids, String(flags.status), {
          note: flags.note !== undefined ? String(flags.note) : undefined,
          env: io.env,
          warn: (m) => io.stderr(`[warn] ${m}\n`),
        });
        if (flags.json) {
          io.stdout(JSON.stringify(res) + '\n');
        } else {
          io.stdout(`已将 ${res.count} 个岗位标记为 ${res.status}，写入 ${res.file}\n`);
        }
        return 0;
      }
      const tracker = loadTracker(io.env, { warn: (m) => io.stderr(`[warn] ${m}\n`) });
      const stats = getTrackerStats(tracker);
      if (flags.list) {
        const statusFilter = typeof flags.status === 'string' ? flags.status : null;
        const limit = flags.limit ? Number(flags.limit) : 50;
        const items = listTrackedJobs(tracker, { status: statusFilter, limit });
        if (flags.json) {
          io.stdout(JSON.stringify({ stats, items }, null, 2) + '\n');
          return 0;
        }
        const header = ['状态', '岗位', '公司', '薪资', 'id'].join('\t');
        const rows = items.map((j) => [j.status, j.title || '-', j.company || '-', j.salary || '-', j.id].join('\t'));
        io.stdout(`${[header, ...rows].join('\n')}\n共 ${items.length} 条\n`);
        return 0;
      }
      if (flags.json) {
        io.stdout(JSON.stringify(stats, null, 2) + '\n');
        return 0;
      }
      io.stdout(
        `岗位追踪统计：总计 ${stats.total} | 已看(seen) ${stats.seen} | 已投(applied) ${stats.applied} | 约面(interview) ${stats.interview} | 忽略(ignored) ${stats.ignored}\n`,
      );
      return 0;
    },
  },
  apply: {
    describe: '可控自动打招呼投递（默认预演不发送；加 --confirm 才实际执行，含每日上限与熔断）',
    run: async (args, io) => {
      const flags = parseFlags(args);
      const inputFile = flags.input || flags.in;
      if (!inputFile) {
        io.stderr('用法：dsh-boss-job apply --input <report.json|details.json> [--evaluation <eval.json>] [--limit 10] [--min-score 3.5] [--confirm] [--json]\n');
        return 1;
      }
      const loaded = readJobsAndEval(String(inputFile));
      const evalFile = flags.evaluation || flags.eval;
      const evaluation = evalFile ? JSON.parse(readFileSync(String(evalFile), 'utf8')) : loaded.evaluation;
      const plan = planApply({
        jobs: loaded.jobs,
        evaluation,
        minScore: flags['min-score'] !== undefined ? Number(flags['min-score']) : null,
        limit: flags.limit !== undefined ? Number(flags.limit) : 10,
        env: io.env,
      });

      if (!flags.confirm) {
        if (flags.json) {
          io.stdout(JSON.stringify({ dryRun: true, ...plan }, null, 2) + '\n');
          return 0;
        }
        io.stdout(`【预演模式】今日打招呼已用 ${plan.quota.greets}/${plan.quota.maxDailyGreets}，本次待投 ${plan.selectedCount} 个（跳过 ${plan.skippedCount} 个）：\n`);
        for (const item of plan.selected) {
          io.stdout(`- ${item.title} @ ${item.company}（${item.salary || '未知'}，评分 ${item.score ?? '-'}）${item.greeting ? ' [含定制开场白]' : ''}\n`);
        }
        io.stdout('\n确认无误后追加 --confirm 执行实际打招呼（每条间隔 8–15 秒，遇风控自动停止）。\n');
        return 0;
      }

      if (!plan.selected.length) {
        io.stdout('没有可执行的候选岗位（已全部跳过或达到今日配额）。\n');
        return 0;
      }

      const chromePath = flags.chrome || findChrome({ env: io.env });
      if (!chromePath) {
        io.stderr(MISSING_BROWSER_HINT);
        return 2;
      }
      const session = await openSession({ chromePath, env: io.env });
      try {
        const cookies = await readCookies(session.port);
        if (!hasLoginCookie(cookies)) {
          io.stderr('未检测到登录态，请先运行 `dsh-boss-job login`。\n');
          return 3;
        }
        const res = await executeApply({
          cdp: session.cdp,
          candidates: plan.selected,
          env: io.env,
          onProgress: (p) => io.stderr(`[apply] (${p.index}/${p.total}) ${p.id} -> ${p.status}\n`),
        });
        for (const w of res.warnings) io.stderr(`[warn] ${w}\n`);
        if (flags.json) {
          io.stdout(JSON.stringify(res, null, 2) + '\n');
        } else {
          io.stdout(`完成打招呼 ${res.greetedCount} 个（共尝试 ${res.totalAttempted} 个），今日配额剩余 ${res.quota.remainingGreets}。${res.aborted ? ` 已熔断：${res.abortReason}` : ''}\n`);
        }
        return res.aborted ? 5 : 0;
      } finally {
        session.cdp.close();
      }
    },
  },
  chat: {
    describe: '读取 Boss 聊天收件箱、会话记录或发送安全受控回复（子命令：inbox / read / reply）',
    run: async (args, io) => {
      const sub = args[0] && !args[0].startsWith('--') ? args[0] : 'inbox';
      const flags = parseFlags(args.slice(args[0] && !args[0].startsWith('--') ? 1 : 0));
      const chromePath = flags.chrome || findChrome({ env: io.env });
      if (!chromePath) {
        io.stderr(MISSING_BROWSER_HINT);
        return 2;
      }
      const session = await openSession({ chromePath, env: io.env, url: 'https://www.zhipin.com/web/geek/chat' });
      try {
        const cookies = await readCookies(session.port);
        if (!hasLoginCookie(cookies)) {
          io.stderr('未检测到登录态，请先运行 `dsh-boss-job login`。\n');
          return 3;
        }
        if (sub === 'inbox') {
          const res = await fetchInbox({
            cdp: session.cdp,
            unreadOnly: Boolean(flags['unread-only'] || flags.unreadOnly),
            limit: flags.limit ? Number(flags.limit) : 20,
            env: io.env,
          });
          if (flags.json) {
            io.stdout(JSON.stringify(res, null, 2) + '\n');
            return 0;
          }
          io.stdout(`收件箱共 ${res.count} 条会话（需真人接管 ${res.needsHumanCount} 条），已保存 ${res.file}\n`);
          for (const it of res.items) {
            const flag = it.triage.needsHuman ? `[需人工:${it.triage.category}]` : `[${it.triage.category}]`;
            io.stdout(`#${it.index} ${flag} ${it.bossName} @ ${it.company}（未读 ${it.unreadCount}）：${it.lastMsg.slice(0, 60)}\n`);
          }
          return 0;
        }
        if (sub === 'read') {
          const res = await readThread({
            cdp: session.cdp,
            bossName: flags.name ? String(flags.name) : '',
            company: flags.company ? String(flags.company) : '',
            index: flags.index !== undefined ? Number(flags.index) : null,
          });
          if (flags.json) {
            io.stdout(JSON.stringify(res, null, 2) + '\n');
            return 0;
          }
          io.stdout(`会话：${res.matchedPreview}\n分流判定：${res.triage.needsHuman ? '需人工接管' : '可 AI 辅助'}（${res.triage.reason}）\n`);
          for (const m of res.messages) {
            io.stdout(`[${m.sender}] ${m.text}\n`);
          }
          return 0;
        }
        if (sub === 'reply') {
          if (!flags.text) {
            io.stderr('用法：dsh-boss-job chat reply --name <HR名> [--company <公司>] --text <内容> [--confirm] [--confirm-handoff]\n');
            return 1;
          }
          const res = await sendChatReply({
            cdp: session.cdp,
            bossName: flags.name ? String(flags.name) : '',
            company: flags.company ? String(flags.company) : '',
            index: flags.index !== undefined ? Number(flags.index) : null,
            text: String(flags.text),
            confirm: Boolean(flags.confirm),
            confirmHandoff: Boolean(flags['confirm-handoff'] || flags.confirmHandoff),
            env: io.env,
          });
          if (flags.json) {
            io.stdout(JSON.stringify(res, null, 2) + '\n');
          } else {
            io.stdout(`${res.sent ? '已发送回复' : (res.message || res.reason || '未发送')}\n`);
          }
          return res.aborted ? 5 : 0;
        }
        io.stderr(`未知 chat 子命令：${sub}（可选 inbox / read / reply）\n`);
        return 1;
      } finally {
        session.cdp.close();
      }
    },
  },
  safety: {
    describe: '查看或调整每日安全配额（--max-greets / --max-replies / --min-score）',
    run: async (args, io) => {
      const flags = parseFlags(args);
      const patch = {};
      if (flags['max-greets'] !== undefined) patch.maxDailyGreets = Number(flags['max-greets']);
      if (flags['max-replies'] !== undefined) patch.maxDailyReplies = Number(flags['max-replies']);
      if (flags['min-score'] !== undefined) patch.minScore = Number(flags['min-score']);
      if (Object.keys(patch).length) {
        updateSafetyConfig(patch, io.env);
      }
      const usage = getDailyUsage(io.env);
      if (flags.json) {
        io.stdout(JSON.stringify(usage, null, 2) + '\n');
      } else {
        io.stdout(
          `今日安全配额（${usage.day}）：\n  打招呼：${usage.greets}/${usage.maxDailyGreets}（剩余 ${usage.remainingGreets}）\n  HR回复：${usage.replies}/${usage.maxDailyReplies}（剩余 ${usage.remainingReplies}）\n  默认最低投递分：${usage.minScore}\n`,
        );
      }
      return 0;
    },
  },
  detail: {
    describe: '抓取职位详情（支持 --input <jobs.json> --limit 15 或 --ids / --file）',
    run: async (args, io) => {
      const flags = parseFlags(args);
      const inputFile = flags.input || flags.in;
      let ids = [];
      if (inputFile) {
        const jobs = readJobs(String(inputFile));
        ids = jobs.map((j) => (typeof j === 'string' ? j : j?.id)).filter(Boolean);
      } else if (flags.ids) {
        ids = String(flags.ids).split(',').map((s) => s.trim()).filter(Boolean);
      } else if (flags.file) {
        ids = readFileSync(String(flags.file), 'utf8')
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean);
      }
      ids = [...new Set(ids)];
      if (!ids.length) {
        io.stderr('用法：dsh-boss-job detail --input <jobs.json|filtered.json> [--limit 15] [--json]\n      或：dsh-boss-job detail --ids <a,b> | --file ids.txt [--json]\n');
        return 1;
      }
      const requestedLimit = flags.limit !== undefined ? Number(flags.limit) : 60;
      const limit = Number.isFinite(requestedLimit) ? Math.min(60, Math.max(1, Math.floor(requestedLimit))) : 60;
      if (ids.length > limit) {
        io.stderr(`本次上限 ${limit} 个（单次最高 60），已截取前 ${limit} 个（共 ${ids.length} 个）。\n`);
        ids = ids.slice(0, limit);
      }
      const chromePath = flags.chrome || findChrome({ env: io.env });
      if (!chromePath) {
        io.stderr(MISSING_BROWSER_HINT);
        return 2;
      }
      const session = await openSession({ chromePath, env: io.env });
      try {
        const cookies = await readCookies(session.port);
        if (!hasLoginCookie(cookies)) {
          io.stderr('未检测到登录态，请先运行 `dsh-boss-job login`。\n');
          return 3;
        }
        const { jobs, warnings, aborted } = await fetchDetails({
          cdp: session.cdp,
          ids,
          warn: (m) => io.stderr(`[warn] ${m}\n`),
        });
        for (const warning of warnings) io.stderr(`[warn] ${warning}\n`);
        const dir = join(jobsDir(timestamp(), io.env));
        mkdirSync(dir, { recursive: true });
        const file = join(dir, 'details.json');
        writeFileSync(file, JSON.stringify(jobs, null, 2) + '\n', 'utf8');
        if (flags.json) {
          io.stdout(JSON.stringify(jobs) + '\n');
        } else {
          const rows = jobs.map((j) => ({ title: j.title, salaryRaw: j.salary, area: j.city, company: j.company, id: j.id }));
          io.stdout(`${table(rows)}\n共 ${jobs.length} 条，已保存到 ${file}\n`);
        }
        return aborted ? 5 : 0;
      } finally {
        session.cdp.close();
      }
    },
  },
  filter: {
    describe: '按 preferences.json 做硬筛',
    run: async (args, io) => {
      const flags = parseFlags(args);
      const inputFile = flags.input || flags.in;
      if (!inputFile) {
        io.stderr('用法：dsh-boss-job filter --input <jobs.json|details.json> [--out <dir>] [--json]\n');
        return 1;
      }
      const jobs = readJobs(String(inputFile));
      const prefs = loadPrefs(io.env, { warn: (m) => io.stderr(`[warn] ${m}\n`) });
      const { kept, rejected } = applyFilters(jobs, prefs);
      const dir = flags.out ? String(flags.out) : jobsDir(timestamp(), io.env);
      mkdirSync(dir, { recursive: true });
      const file = join(dir, 'filtered.json');
      writeFileSync(file, JSON.stringify({ kept, rejected }, null, 2) + '\n', 'utf8');
      if (flags.json) {
        io.stdout(JSON.stringify({ keptCount: kept.length, rejectedCount: rejected.length, file, kept, rejected }) + '\n');
        return 0;
      }
      io.stdout(`保留 ${kept.length} 个，剔除 ${rejected.length} 个，已写入 ${file}\n`);
      for (const item of rejected.slice(0, 10)) {
        io.stdout(`- ${item.job.title}：${item.reasons.join('；')}\n`);
      }
      return 0;
    },
  },
  export: {
    describe: '把筛选结果渲染成 Markdown + 单文件交互式 HTML 报告',
    run: async (args, io) => {
      const flags = parseFlags(args);
      const inputFile = flags.input || flags.in;
      if (!inputFile) {
        io.stderr('用法：dsh-boss-job export --input <filtered.json|details.json> [--evaluation <eval.json>] [--out <dir>]\n');
        return 1;
      }
      const parsed = JSON.parse(readFileSync(String(inputFile), 'utf8'));
      const jobs = Array.isArray(parsed) ? parsed : Array.isArray(parsed.kept) ? parsed.kept : parsed.jobs || [];
      const rejected = Array.isArray(parsed.rejected) ? parsed.rejected : [];
      const prefs = loadPrefs(io.env, { warn: (m) => io.stderr(`[warn] ${m}\n`) });
      let evaluation = {};
      const evalFile = flags.evaluation || flags.eval;
      if (evalFile) evaluation = JSON.parse(readFileSync(String(evalFile), 'utf8'));
      const outDir = flags.out ? String(flags.out) : reportsDir(timestamp(), io.env);
      const mdPath = exportReport({
        outDir,
        prefs,
        jobs,
        rejected,
        evaluation,
        generatedAt: new Date().toISOString().slice(0, 10),
      });
      const htmlPath = join(dirname(mdPath), 'report.html');
      io.stdout(`Markdown 报告：${mdPath}\n交互式网页报告：${htmlPath}\n`);
      return 0;
    },
  },
  setup: {
    describe: '把 Skill 安装到 Claude Code / Cursor / Codex / DSH，并打印 MCP 配置',
    run: async (args, io) => {
      const flags = parseFlags(args);
      const host = String(flags.host || 'auto');
      const result = installSkill({ host, cwd: io.cwd, env: io.env });
      io.stdout(`Skill 已安装（${result.host}）：${result.target}${result.existed ? '（已存在，未覆盖）' : ''}\n`);
      io.stdout('\nClaude Code 一行接入 MCP：\n');
      io.stdout(`  ${claudeMcpAddCommand()}\n`);
      io.stdout('\n其他宿主（Cursor / Codex / DSH）MCP JSON 配置：\n');
      io.stdout(JSON.stringify(mcpConfigSnippet(), null, 2) + '\n');
      io.stdout('\n下一步：npx dsh-boss-job login\n');
      return 0;
    },
  },
  doctor: {
    describe: '自检：Chrome/Edge、端口、登录态、数据目录',
    run: async (args, io) => {
      const flags = parseFlags(args);
      const chromePath = flags.chrome || findChrome({ env: io.env });
      const lines = [
        'boss-job-agent (dsh-boss-job) doctor',
        `  Node       ${process.version}`,
        `  浏览器     ${chromePath || '未找到'}`,
        `  数据目录   ${dataDir(io.env)}`,
      ];
      const rt = readRuntime(io.env);
      let devtoolsAlive = false;
      if (rt?.port) {
        try {
          await waitForDevtools(rt.port, { timeoutMs: 1200 });
          devtoolsAlive = true;
        } catch {
          devtoolsAlive = false;
        }
        let pidAlive = false;
        if (!devtoolsAlive && rt.pid) {
          try {
            process.kill(rt.pid, 0);
            pidAlive = true;
          } catch {
            pidAlive = false;
          }
        }
        const statusNote = devtoolsAlive
          ? '（DevTools 运行中）'
          : pidAlive
            ? '（进程存活但 DevTools 不可达）'
            : '（进程已退出，下次启动会重开）';
        lines.push(`  runtime    port ${rt.port} pid ${rt.pid}${statusNote}`);
      } else {
        lines.push('  runtime    无（首次 login 会自动创建专用浏览器 profile）');
      }
      lines.push(`  profile    ${profileDir(io.env)}`);
      let loginState = 'unknown（没有运行中的专用浏览器）';
      if (rt?.port && devtoolsAlive) {
        try {
          const cookies = await readCookies(rt.port, { timeoutMs: 2000 });
          if (!hasLoginCookie(cookies)) {
            loginState = '未登录（运行 login）';
          } else {
            const needsLogin = await pageRequiresLogin(rt.port).catch(() => false);
            loginState = needsLogin ? '登录态已失效（运行 login 重新登录）' : '已登录';
          }
        } catch {
          loginState = 'unknown（DevTools 不可达，运行 login 重开窗口）';
        }
      }
      lines.push(`  登录态     ${loginState}`);
      if (!chromePath) {
        lines.push('', MISSING_BROWSER_HINT.trim());
        io.stdout(lines.join('\n') + '\n');
        return 2;
      }
      io.stdout(lines.join('\n') + '\n');
      return 0;
    },
  },
  mcp: {
    describe: '以 MCP stdio server 方式运行（给宿主 agent 用）',
    run: async () => {
      startStdio({});
      await new Promise(() => {});
      return 0;
    },
  },
};

export function helpText() {
  const width = Math.max(...Object.keys(COMMANDS).map((k) => k.length));
  const lines = [
    'boss-job-agent (dsh-boss-job) — AI 辅助的 Boss 直聘筛岗、可控投递与 HR 沟通工具',
    '',
    '用法：dsh-boss-job <command> [options]',
    '',
    '命令：',
    ...Object.entries(COMMANDS).map(([name, c]) => `  ${name.padEnd(width)}  ${c.describe}`),
    '',
    '示例：dsh-boss-job setup --host claude && dsh-boss-job login',
    '      dsh-boss-job resume import --file my-resume.md',
    '      dsh-boss-job search --queries "关键词A,关键词B" --cities "杭州,上海" --only-new',
    '      dsh-boss-job apply --input <report.json> --limit 10           # 预演',
    '      dsh-boss-job apply --input <report.json> --limit 10 --confirm # 确认投递',
    '      dsh-boss-job chat inbox --unread-only',
    '      dsh-boss-job safety',
  ];
  return lines.join('\n') + '\n';
}

export async function main(argv = process.argv.slice(2), io = {}) {
  const out = {
    stdout: io.stdout || ((s) => process.stdout.write(s)),
    stderr: io.stderr || ((s) => process.stderr.write(s)),
    env: io.env || process.env,
    cwd: io.cwd || process.cwd(),
  };

  if (argv.includes('--version') || argv.includes('-v')) {
    out.stdout(pkg.version + '\n');
    return 0;
  }
  if (argv.length === 0 || argv.includes('--help') || argv.includes('-h')) {
    out.stdout(helpText());
    return 0;
  }
  const [name, ...rest] = argv;
  const cmd = COMMANDS[name];
  if (!cmd) {
    out.stderr(`未知命令：${name}\n\n`);
    out.stdout(helpText());
    return 1;
  }
  return cmd.run(rest, out);
}

const direct = process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url;
if (direct) {
  main()
    .then((code) => {
      process.exitCode = code;
    })
    .catch((err) => {
      process.stderr.write((err && err.stack ? err.stack : String(err)) + '\n');
      process.exitCode = 1;
    });
}
