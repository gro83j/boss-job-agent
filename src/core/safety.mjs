/**
 * Safety circuit-breakers, daily rate-limit quotas, and deterministic HR message
 * triage (human-handoff gate) for safeguarded auto-greeting and AI-assisted chat.
 *
 * All write actions (greeting / replying) MUST consult this module before acting.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { safetyFile } from './paths.mjs';

export const HARD_MAX_DAILY_GREETS = 50;
export const HARD_MAX_DAILY_REPLIES = 80;

export const DEFAULT_SAFETY = {
  version: 1,
  maxDailyGreets: 30,
  maxDailyReplies: 40,
  minScore: 3.5,
  greetDelayMs: [8000, 15000],
  replyDelayMs: [4000, 8000],
  daily: {},
};

const CAPTCHA_RE = /安全验证|请完成验证|验证身份|滑块验证|账号异常|操作过于频繁|行为异常/;
const LIMIT_RE = /今日沟通.{0,8}上限|已达今日上限|沟通过多|次数已用完|明天再试|开聊人数已达上限/;
const LOGIN_RE = /登录后查看|登录\/注册|请先登录|扫码登录/;

const HANDOFF_RULES = [
  {
    category: 'interview',
    label: '面试邀约/时间确认',
    re: /面试|约面|约个时间|视频面|线上面|现场面|初试|复试|终面|腾讯会议|飞书会议|钉钉会议|几点方便|什么时候方便|安排.{0,4}面/,
  },
  {
    category: 'salary',
    label: '具体薪资/Offer谈判',
    re: /期望薪资|薪资范围|目前薪资|上家薪资|薪资结构|年包|税前|底薪多少|提成多少|流水|offer|谈薪|降薪|薪资能接受/,
  },
  {
    category: 'contact_or_privacy',
    label: '交换隐私联系方式/敏感信息',
    re: /微信号|加微信|加个微信|加你微信|换微信|手机号|留个电话|电话联系|方便电话|婚育|结婚|生孩子|背调|身份证/,
  },
  {
    category: 'contract_or_schedule',
    label: '工作制/合同/外包底线确认',
    re: /接受单休|接受大小周|经常加班|能接受出差|驻场|劳务派遣|外包合同|试用期打折|最低基数/,
  },
  {
    category: 'rejection',
    label: '明确不合适/已招满',
    re: /不太合适|暂不合适|暂不匹配|已招满|岗位已关闭|停止招聘|感谢关注|不太符合/,
  },
];

const RESUME_REQ_RE = /发.{0,4}简历|附件简历|一份简历|看看简历|投.{0,2}简历|发我.{0,4}简历|方便发下简历/;

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

export function dateKey(now = Date.now()) {
  const d = typeof now === 'string' ? new Date(now) : new Date(now);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function clampCap(value, fallback, hardMax) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(hardMax, Math.floor(n));
}

export function loadSafety(env = process.env, { warn = () => {} } = {}) {
  const file = safetyFile(env);
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8'));
    const base = clone(DEFAULT_SAFETY);
    return {
      ...base,
      ...(raw && typeof raw === 'object' ? raw : {}),
      maxDailyGreets: clampCap(raw?.maxDailyGreets, base.maxDailyGreets, HARD_MAX_DAILY_GREETS),
      maxDailyReplies: clampCap(raw?.maxDailyReplies, base.maxDailyReplies, HARD_MAX_DAILY_REPLIES),
      daily: raw?.daily && typeof raw.daily === 'object' ? raw.daily : {},
    };
  } catch (err) {
    if (err && err.code === 'ENOENT') return clone(DEFAULT_SAFETY);
    warn(`安全配置文件损坏，已重置为默认值：${err.message}`);
    return clone(DEFAULT_SAFETY);
  }
}

export function saveSafety(config, env = process.env) {
  const file = safetyFile(env);
  mkdirSync(dirname(file), { recursive: true });
  const normalized = {
    ...clone(DEFAULT_SAFETY),
    ...(config || {}),
    maxDailyGreets: clampCap(config?.maxDailyGreets, DEFAULT_SAFETY.maxDailyGreets, HARD_MAX_DAILY_GREETS),
    maxDailyReplies: clampCap(config?.maxDailyReplies, DEFAULT_SAFETY.maxDailyReplies, HARD_MAX_DAILY_REPLIES),
    daily: config?.daily && typeof config.daily === 'object' ? config.daily : {},
  };
  writeFileSync(file, JSON.stringify(normalized, null, 2) + '\n', 'utf8');
  return file;
}

export function updateSafetyConfig(patch = {}, env = process.env) {
  const current = loadSafety(env);
  const next = {
    ...current,
    ...(patch.maxDailyGreets !== undefined ? { maxDailyGreets: clampCap(patch.maxDailyGreets, current.maxDailyGreets, HARD_MAX_DAILY_GREETS) } : {}),
    ...(patch.maxDailyReplies !== undefined ? { maxDailyReplies: clampCap(patch.maxDailyReplies, current.maxDailyReplies, HARD_MAX_DAILY_REPLIES) } : {}),
    ...(patch.minScore !== undefined && Number.isFinite(Number(patch.minScore)) ? { minScore: Number(patch.minScore) } : {}),
  };
  const file = saveSafety(next, env);
  return { file, config: next };
}

export function getDailyUsage(env = process.env, now = Date.now()) {
  const cfg = loadSafety(env);
  const day = dateKey(now);
  const entry = cfg.daily[day] || { greets: 0, replies: 0 };
  return {
    day,
    greets: entry.greets || 0,
    replies: entry.replies || 0,
    maxDailyGreets: cfg.maxDailyGreets,
    maxDailyReplies: cfg.maxDailyReplies,
    remainingGreets: Math.max(0, cfg.maxDailyGreets - (entry.greets || 0)),
    remainingReplies: Math.max(0, cfg.maxDailyReplies - (entry.replies || 0)),
    minScore: cfg.minScore,
  };
}

export function recordGreetUsage(count = 1, env = process.env, now = Date.now()) {
  const cfg = loadSafety(env);
  const day = dateKey(now);
  const entry = cfg.daily[day] || { greets: 0, replies: 0 };
  entry.greets = (entry.greets || 0) + count;
  cfg.daily[day] = entry;
  saveSafety(cfg, env);
  return getDailyUsage(env, now);
}

export function recordReplyUsage(count = 1, env = process.env, now = Date.now()) {
  const cfg = loadSafety(env);
  const day = dateKey(now);
  const entry = cfg.daily[day] || { greets: 0, replies: 0 };
  entry.replies = (entry.replies || 0) + count;
  cfg.daily[day] = entry;
  saveSafety(cfg, env);
  return getDailyUsage(env, now);
}

/**
 * Inspect page text / URL for platform risk signals that require immediate halt.
 */
export function detectRiskState({ body = '', href = '' } = {}) {
  const text = String(body || '');
  const url = String(href || '');
  if (/security-check|verify-slider|_security_check/i.test(url) || CAPTCHA_RE.test(text)) {
    return { risk: true, type: 'captcha', reason: '检测到 Boss 直聘安全验证或频繁操作提醒，已立即熔断停止' };
  }
  if (LIMIT_RE.test(text)) {
    return { risk: true, type: 'daily_limit', reason: '检测到平台当日沟通人数上限提示，已立即熔断停止' };
  }
  if (/\/web\/user\//.test(url) || LOGIN_RE.test(text)) {
    return { risk: true, type: 'login_required', reason: '检测到登录态失效，请重新运行 dsh-boss-job login' };
  }
  return { risk: false, type: null, reason: '' };
}

/**
 * Deterministic HR message classifier.
 * Guarantees that interview scheduling, salary negotiation, personal contact
 * exchange, schedule/contract commitments, and rejections ALWAYS require human handoff.
 */
export function classifyMessage(text) {
  const raw = String(text || '').trim();
  if (!raw) {
    return {
      category: 'routine',
      needsHuman: false,
      matchedTriggers: [],
      reason: '空消息或常规开场',
    };
  }
  const matched = [];
  for (const rule of HANDOFF_RULES) {
    if (rule.re.test(raw)) {
      matched.push({ category: rule.category, label: rule.label });
    }
  }
  if (matched.length) {
    return {
      category: matched[0].category,
      needsHuman: true,
      matchedTriggers: matched.map((m) => m.label),
      reason: `涉及「${matched.map((m) => m.label).join('、')}」，必须由真人接管决策`,
    };
  }
  if (RESUME_REQ_RE.test(raw)) {
    return {
      category: 'resume_request',
      needsHuman: false,
      matchedTriggers: ['索要简历'],
      reason: 'HR 索要简历，可礼貌回复并在确认后发送简历',
    };
  }
  return {
    category: 'routine',
    needsHuman: false,
    matchedTriggers: [],
    reason: '常规寒暄或基础信息询问，可依据简历与问答底稿草拟回复',
  };
}
