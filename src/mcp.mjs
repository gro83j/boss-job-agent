import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { findChrome, waitForDevtools } from './core/chrome.mjs';
import { ensureChrome, goto, hasLoginCookie, LOGIN_URL, pageRequiresLogin, readCookies } from './core/auth.mjs';
import { sleep } from './core/cdp.mjs';
import { openSession } from './core/session.mjs';
import { searchJobs } from './core/search.mjs';
import { resolveCities } from './core/city.mjs';
import { fetchDetails } from './core/detail.mjs';
import { loadPrefs, mergePrefs, savePrefs } from './core/prefs.mjs';
import { applyFilters } from './core/filter.mjs';
import { summarizeMarket } from './core/market.mjs';
import { loadCandidateProfile, loadQa, mergeQa, saveQa, saveResume } from './core/resume.mjs';
import { getTrackerStats, importStatuses, listTrackedJobs, loadTracker, markJobStatus, recordSeen } from './core/tracker.mjs';
import { executeApply, planApply } from './core/apply.mjs';
import { fetchInbox, readThread, sendChatReply } from './core/chat.mjs';
import { exportReport } from './core/report.mjs';
import { dataDir, jobsDir, reportsDir } from './core/paths.mjs';
import { readRuntime } from './core/runtime.mjs';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

export const PROTOCOL_VERSION = '2024-11-05';

export const TOOLS = [
  {
    name: 'boss_doctor',
    description: '检查 Chrome/Edge、数据目录、专用 profile 与登录态是否就绪',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'boss_login',
    description: '打开专用浏览器窗口并检查是否已登录（用户需在窗口内扫码/验证码登录）',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'boss_search',
    description: '按关键词搜索 Boss 直聘职位列表，支持 onlyNew 每日增量去重，落盘 JSON 并返回 file 路径、marketSummary 行情统计与精简卡片',
    inputSchema: {
      type: 'object',
      properties: {
        queries: { type: 'array', items: { type: 'string' }, description: '多个岗位方向关键词' },
        query: { type: 'string', description: '单个关键词（兼容旧调用；与 queries 二选一）' },
        cities: { type: 'array', items: { type: 'string' }, description: '多个城市名或 code（国内城市，支持跨地区）' },
        city: { type: 'string', description: '单个城市名或 code（兼容旧调用）' },
        pages: { type: 'number', description: '每个关键词页数，默认 1，最大 3' },
        onlyNew: { type: 'boolean', description: '为 true 时只返回历史上未抓取过的新岗位（每日增量去重）' },
      },
    },
  },
  {
    name: 'boss_filter',
    description: '按 preferences.json 对搜索列表或详情做硬筛，落盘 filtered.json 并返回精简保留/剔除结果',
    inputSchema: {
      type: 'object',
      properties: {
        input: { type: 'string', description: 'boss_search 或 boss_detail 返回的本地 JSON 文件路径（推荐，省 Token）' },
        jobs: { type: 'array', items: { type: 'object' }, description: '直接传入岗位数组（与 input 二选一）' },
        prefs: { type: 'object', description: '可选：临时合并的筛选偏好（仅本次生效，不写盘）' },
      },
    },
  },
  {
    name: 'boss_detail',
    description: '抓取职位详情（JD 正文、公司、招聘者活跃状态），落盘 details.json 并返回截断后的精简详情',
    inputSchema: {
      type: 'object',
      properties: {
        input: { type: 'string', description: 'boss_search 或 boss_filter 返回的本地 JSON 文件路径（推荐）' },
        ids: { type: 'array', items: { type: 'string' }, description: '直接传入 job id 列表（与 input 二选一）' },
        limit: { type: 'number', description: '本次最多抓取数量，默认 15，最大 60' },
        jdMaxChars: { type: 'number', description: '返回给模型的 JD 截断字数，默认 1500（磁盘文件保留全文）' },
      },
    },
  },
  {
    name: 'boss_prefs_get',
    description: '读取岗位偏好 preferences.json（城市/薪资/方向/经验/排除项）',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'boss_prefs_set',
    description: '合并写入岗位偏好（浅合并，avoid/keywords 等排除项去重）',
    inputSchema: {
      type: 'object',
      properties: { prefs: { type: 'object', description: '要合并的偏好片段' } },
      required: ['prefs'],
    },
  },
  {
    name: 'boss_resume_get',
    description: '读取本地候选人简历（resume.md）与问答底稿（qa.json），用于简历感知打分、定制开场白与 HR 沟通草稿',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'boss_resume_set',
    description: '写入本地简历（resume 文本或 fromFile 文件路径）和/或合并候选人问答底稿（qa）',
    inputSchema: {
      type: 'object',
      properties: {
        resume: { type: 'string', description: '简历纯文本或 Markdown 正文' },
        fromFile: { type: 'string', description: '从本地文件路径导入简历文本' },
        qa: {
          type: 'object',
          description: '候选人问答底稿片段：{ currentStatus, availability, expectedSalary, leaveReason, highlights[], bottomLines[], customFaq{} }',
        },
      },
    },
  },
  {
    name: 'boss_track',
    description: '管理本地岗位追踪库（tracker.json）：查看统计、列出岗位、标记 applied/ignored/interview/seen，或导入 HTML 报告导出的状态 JSON',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['stats', 'list', 'mark', 'import'], description: '默认 stats' },
        status: { type: 'string', enum: ['seen', 'applied', 'ignored', 'interview'], description: 'mark 时的目标状态，或 list 时的过滤状态' },
        ids: { type: 'array', items: { type: 'string' }, description: 'mark 时的岗位 id 列表' },
        note: { type: 'string', description: 'mark 时的可选备注' },
        limit: { type: 'number', description: 'list 时最大返回条数，默认 50' },
        file: { type: 'string', description: 'import 时的状态 JSON 文件路径' },
        statuses: { type: 'object', description: 'import 时直接传入 { [jobId]: status }' },
      },
    },
  },
  {
    name: 'boss_export',
    description: '把已抓取岗位与 AI 评分（含定制开场白 greeting 与短板 missingSkills）渲染成 Markdown + 单文件交互式 HTML 报告',
    inputSchema: {
      type: 'object',
      properties: {
        input: { type: 'string', description: 'details.json 或 filtered.json 的本地路径（推荐，省 Token）' },
        jobs: { type: 'array', items: { type: 'object' }, description: '直接传入岗位数组（兼容旧调用）' },
        evaluation: {
          type: 'object',
          description: '{ [jobId]: { fit, reachability, growth, risk, score, reason, greeting?, missingSkills?, riskFlags? } }',
        },
        outDir: { type: 'string' },
      },
    },
  },
  {
    name: 'boss_apply_plan',
    description: '只读预演自动打招呼计划：结合 tracker.json 去重、按评分阈值与今日剩余配额生成待投清单（绝不点击发送）',
    inputSchema: {
      type: 'object',
      properties: {
        input: { type: 'string', description: 'report.json / details.json / filtered.json 路径' },
        evaluation: { type: 'object', description: '可选：评分与定制开场白映射 { [jobId]: { score, greeting } }' },
        minScore: { type: 'number', description: '最低投递分（默认读取 safety.json，通常 3.5）' },
        limit: { type: 'number', description: '本次最多计划数量，默认 10' },
      },
      required: ['input'],
    },
  },
  {
    name: 'boss_apply_run',
    description: '执行已确认的自动打招呼投递（必须传 confirm=true；内置每日上限、8–15s 随机间隔、防重检测与风控熔断）',
    inputSchema: {
      type: 'object',
      properties: {
        input: { type: 'string', description: 'report.json / details.json 路径' },
        ids: { type: 'array', items: { type: 'string' }, description: '可选：限定只投这些已确认的 jobId' },
        greetings: { type: 'object', description: '可选：{ [jobId]: "定制开场白" }' },
        minScore: { type: 'number', description: '最低投递分阈值' },
        limit: { type: 'number', description: '本次最多投递数量，默认 10' },
        confirm: { type: 'boolean', description: '安全确认开关：必须为 true 才会真正点击立即沟通，否则只返回预演计划' },
      },
      required: ['input'],
    },
  },
  {
    name: 'boss_chat_inbox',
    description: '读取 Boss 直聘聊天收件箱并自动按敏感规则分流（标出哪些 HR 回复涉及面试/谈薪/隐私需真人接管）',
    inputSchema: {
      type: 'object',
      properties: {
        unreadOnly: { type: 'boolean', description: '是否仅返回未读会话，默认 false' },
        limit: { type: 'number', description: '最多返回条数，默认 20，最大 50' },
      },
    },
  },
  {
    name: 'boss_chat_thread',
    description: '打开指定 HR 的聊天窗口读取最近消息与分流判定（不发送任何消息）',
    inputSchema: {
      type: 'object',
      properties: {
        bossName: { type: 'string', description: 'HR 姓名关键词' },
        company: { type: 'string', description: '公司名关键词' },
        index: { type: 'number', description: '或直接按收件箱序号（0 起）打开' },
      },
    },
  },
  {
    name: 'boss_chat_reply',
    description: '向指定 HR 发送回复（默认预演不发；传 confirm=true 才发；若 HR 最新消息触发面试/谈薪/隐私等人工接管规则会自动拦截，除非显式 confirmHandoff=true）',
    inputSchema: {
      type: 'object',
      properties: {
        bossName: { type: 'string', description: 'HR 姓名关键词' },
        company: { type: 'string', description: '公司名关键词' },
        index: { type: 'number', description: '或按收件箱序号（0 起）定位' },
        text: { type: 'string', description: '准备发送的回复正文' },
        confirm: { type: 'boolean', description: '为 true 时真正执行发送；默认 false 仅预演' },
        confirmHandoff: { type: 'boolean', description: '仅当用户已亲自确认敏感议题回复内容时才设为 true' },
      },
      required: ['text'],
    },
  },
];

const envOf = (ctx) => ctx.env || process.env;

function timestamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function safeName(value) {
  return String(value || 'batch').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40);
}

function readJobsPayload(file) {
  const parsed = JSON.parse(readFileSync(String(file), 'utf8'));
  if (Array.isArray(parsed)) return { jobs: parsed, rejected: [], evaluation: {} };
  const evaluation = parsed.evaluation && typeof parsed.evaluation === 'object' ? parsed.evaluation : {};
  if (Array.isArray(parsed.kept)) {
    return { jobs: parsed.kept, rejected: Array.isArray(parsed.rejected) ? parsed.rejected : [], evaluation };
  }
  if (Array.isArray(parsed.jobs)) {
    return { jobs: parsed.jobs, rejected: Array.isArray(parsed.rejected) ? parsed.rejected : [], evaluation };
  }
  throw new Error(`无法从 ${file} 读出职位数组`);
}

function compactSearchJob(j) {
  return {
    id: j.id,
    title: j.title,
    salaryRaw: j.salaryRaw || j.salary || '',
    salaryReliable: j.salaryReliable,
    city: j.city,
    area: j.area,
    exp: j.exp,
    degree: j.degree,
    company: j.company,
    bossOnline: j.bossOnline,
    activeText: j.activeText,
    tags: j.tags,
    url: j.url,
    searchQuery: j.searchQuery,
    searchCity: j.searchCity,
    isNew: j.isNew,
    trackStatus: j.trackStatus,
  };
}

function compactDetailJob(j, jdMaxChars = 1500) {
  const jd = typeof j.jd === 'string' ? j.jd : '';
  const truncated = jdMaxChars > 0 && jd.length > jdMaxChars;
  return {
    id: j.id,
    title: j.title,
    salary: j.salary,
    salaryMin: j.salaryMin,
    salaryMax: j.salaryMax,
    exp: j.exp,
    degree: j.degree,
    city: j.city,
    area: j.area,
    company: j.company,
    companySize: j.companySize,
    companyIndustry: j.companyIndustry,
    activeText: j.activeText,
    bossName: j.bossName,
    bossTitle: j.bossTitle,
    tags: j.tags,
    address: j.address,
    url: j.url,
    jd: truncated ? `${jd.slice(0, jdMaxChars)}…（已截断，完整 JD 见 file）` : jd,
  };
}

function requireChrome(ctx) {
  const chrome = (ctx.chrome && ctx.chrome.find) || findChrome;
  const chromePath = chrome({ env: envOf(ctx) });
  if (!chromePath) throw new Error('未找到 Chrome 或 Edge：请安装 Google Chrome / Microsoft Edge，或设置 CHROME_PATH 环境变量');
  return chromePath;
}

const MCP_TOOL_HANDLERS = {
  async boss_doctor(_args, ctx) {
    const env = envOf(ctx);
    const chromePath = ((ctx.chrome && ctx.chrome.find) || findChrome)({ env });
    const rt = readRuntime(env);
    let devtoolsAlive = false;
    let loggedIn = false;
    let loginState = 'unknown（没有运行中的专用浏览器）';
    if (rt?.port) {
      try {
        await waitForDevtools(rt.port, { timeoutMs: 1200 });
        devtoolsAlive = true;
        const cookies = await readCookies(rt.port, { timeoutMs: 2000 });
        if (!hasLoginCookie(cookies)) {
          loginState = '未登录（调用 boss_login）';
        } else {
          const needsLogin = await pageRequiresLogin(rt.port).catch(() => false);
          loggedIn = !needsLogin;
          loginState = needsLogin ? '登录态已失效（重新调用 boss_login）' : '已登录';
        }
      } catch {
        loginState = 'unknown（DevTools 不可达，调用 boss_login 重开窗口）';
      }
    }
    return {
      node: process.version,
      chrome: chromePath,
      browser: chromePath,
      dataDir: dataDir(env),
      runtime: rt,
      devtoolsAlive,
      loggedIn,
      loginState,
    };
  },

  async boss_login(_args, ctx) {
    const chromePath = requireChrome(ctx);
    const { port, pid, reused } = await ensureChrome({ chromePath, env: envOf(ctx), url: LOGIN_URL });
    if (reused) {
      try {
        await goto(port, LOGIN_URL);
      } catch {
        // window still usable
      }
    }
    const cookies = await readCookies(port);
    const loggedIn = hasLoginCookie(cookies);
    return {
      port,
      pid,
      reused,
      loggedIn,
      loginUrl: LOGIN_URL,
      message: loggedIn ? '已登录' : '专用浏览器已打开，请完成登录后再次调用 boss_login 或 boss_search',
    };
  },

  async boss_search(args, ctx) {
    const env = envOf(ctx);
    const chromePath = args.chrome || requireChrome(ctx);
    const session = await openSession({
      chromePath,
      env,
      url: 'https://www.zhipin.com/web/geek/jobs',
    });
    try {
      const cookies = await readCookies(session.port);
      if (!hasLoginCookie(cookies)) throw new Error('未检测到登录态：先调用 boss_login 完成登录');
      const queries = (Array.isArray(args.queries) ? args.queries : args.query ? [args.query] : [])
        .map((q) => String(q).trim())
        .filter(Boolean);
      if (!queries.length) throw new Error('queries 不能为空');
      const cityInputs = Array.isArray(args.cities) ? args.cities : args.city ? [args.city] : [];
      const prefs = ((ctx.prefs && ctx.prefs.load) || (() => loadPrefs(env)))();
      const cityEntries = cityInputs.length ? cityInputs : prefs.cities || [];
      if (!cityEntries.length) throw new Error('cities 不能为空：先完成偏好访谈，或传入城市名');
      const { resolved, unknown } = await resolveCities(session.cdp, env, cityEntries);
      if (!resolved.length) throw new Error(`无法识别城市：${unknown.join('、') || cityEntries.join('、')}`);
      if (queries.length * resolved.length > 12) throw new Error('城市×关键词组合不能超过 12 组');
      const pages = Math.min(3, Math.max(1, Number(args.pages || 1)));
      const jobs = [];
      const seen = new Set();
      const warnings = unknown.length ? [`无法识别城市：${unknown.join('、')}`] : [];
      for (let ci = 0; ci < resolved.length; ci++) {
        const city = resolved[ci];
        for (let qi = 0; qi < queries.length; qi++) {
          const query = queries[qi];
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
      const tracked = recordSeen(jobs, env);
      const onlyNew = args.onlyNew === true;
      const outputJobs = onlyNew ? tracked.fresh : tracked.annotated;

      const dir = jobsDir(timestamp(), env);
      mkdirSync(dir, { recursive: true });
      const suffix = queries.length > 1 ? `-${queries.length}q` : '';
      const file = join(dir, `search-${safeName(queries[0])}${suffix}.json`);
      writeFileSync(file, JSON.stringify(outputJobs, null, 2) + '\n', 'utf8');
      return {
        count: outputJobs.length,
        totalFetched: tracked.totalCount,
        freshCount: tracked.freshCount,
        skippedSeenCount: onlyNew ? tracked.seenCount : 0,
        onlyNew,
        file,
        cities: resolved.map((c) => c.name),
        queries,
        warnings,
        marketSummary: summarizeMarket(outputJobs),
        jobs: outputJobs.map(compactSearchJob),
      };
    } finally {
      session.cdp.close();
    }
  },

  async boss_filter(args, ctx) {
    const env = envOf(ctx);
    let jobs;
    if (args.input) {
      ({ jobs } = readJobsPayload(args.input));
    } else if (Array.isArray(args.jobs)) {
      jobs = args.jobs;
    } else {
      throw new Error('请传入 input 文件路径或 jobs 数组');
    }
    const basePrefs = ((ctx.prefs && ctx.prefs.load) || (() => loadPrefs(env)))();
    const effectivePrefs = args.prefs && typeof args.prefs === 'object' ? mergePrefs(basePrefs, args.prefs) : basePrefs;
    const { kept, rejected } = applyFilters(jobs, effectivePrefs);
    const dir = jobsDir(timestamp(), env);
    mkdirSync(dir, { recursive: true });
    const file = join(dir, 'filtered.json');
    writeFileSync(file, JSON.stringify({ kept, rejected }, null, 2) + '\n', 'utf8');
    return {
      keptCount: kept.length,
      rejectedCount: rejected.length,
      file,
      kept: kept.map(compactSearchJob),
      rejectedSummary: rejected.slice(0, 20).map((r) => ({
        id: r.job?.id,
        title: r.job?.title,
        company: r.job?.company,
        reasons: r.reasons,
      })),
    };
  },

  async boss_detail(args, ctx) {
    const env = envOf(ctx);
    let ids = [];
    if (args.input) {
      const { jobs } = readJobsPayload(args.input);
      ids = jobs.map((j) => (typeof j === 'string' ? j : j?.id)).filter(Boolean);
    } else if (Array.isArray(args.ids)) {
      ids = args.ids.map((s) => String(s || '').trim()).filter(Boolean);
    }
    ids = [...new Set(ids)];
    if (!ids.length) throw new Error('请传入 input 文件路径或非空 ids 数组');
    const requestedLimit = args.limit !== undefined ? Number(args.limit) : 15;
    const limit = Number.isFinite(requestedLimit) ? Math.min(60, Math.max(1, Math.floor(requestedLimit))) : 15;
    const truncatedIds = ids.length > limit;
    const batchIds = ids.slice(0, limit);
    const jdMaxChars = Number.isFinite(Number(args.jdMaxChars)) ? Number(args.jdMaxChars) : 1500;

    const chromePath = args.chrome || requireChrome(ctx);
    const session = await openSession({ chromePath, env });
    try {
      const cookies = await readCookies(session.port);
      if (!hasLoginCookie(cookies)) throw new Error('未检测到登录态：先调用 boss_login 完成登录');
      const { jobs, warnings, aborted } = await fetchDetails({ cdp: session.cdp, ids: batchIds });
      if (truncatedIds) {
        warnings.unshift(`候选共 ${ids.length} 个，本次按 limit=${limit} 截取前 ${limit} 个`);
      }
      const dir = jobsDir(timestamp(), env);
      mkdirSync(dir, { recursive: true });
      const file = join(dir, 'details.json');
      writeFileSync(file, JSON.stringify(jobs, null, 2) + '\n', 'utf8');
      return {
        count: jobs.length,
        totalCandidates: ids.length,
        file,
        aborted,
        warnings,
        jobs: jobs.map((j) => compactDetailJob(j, jdMaxChars)),
      };
    } finally {
      session.cdp.close();
    }
  },

  async boss_prefs_get(_args, ctx) {
    return (ctx.prefs && ctx.prefs.load ? ctx.prefs.load : () => loadPrefs(envOf(ctx)))();
  },

  async boss_prefs_set(args, ctx) {
    const load = (ctx.prefs && ctx.prefs.load) || (() => loadPrefs(envOf(ctx)));
    const save = (ctx.prefs && ctx.prefs.save) || ((prefs) => savePrefs(prefs, envOf(ctx)));
    const next = mergePrefs(load(), args.prefs || {});
    const saved = save(next);
    return { saved, prefs: next };
  },

  async boss_resume_get(_args, ctx) {
    return loadCandidateProfile(envOf(ctx));
  },

  async boss_resume_set(args, ctx) {
    const env = envOf(ctx);
    const result = {};
    if (args.fromFile) {
      const text = readFileSync(String(args.fromFile), 'utf8');
      result.resumeFile = saveResume(text, env);
      result.resumeChars = text.trim().length;
    } else if (typeof args.resume === 'string') {
      result.resumeFile = saveResume(args.resume, env);
      result.resumeChars = args.resume.trim().length;
    }
    if (args.qa && typeof args.qa === 'object') {
      const merged = mergeQa(loadQa(env), args.qa);
      result.qaFile = saveQa(merged, env);
      result.qa = merged;
    }
    if (!result.resumeFile && !result.qaFile) {
      throw new Error('请至少传入 resume、fromFile 或 qa 其中之一');
    }
    return result;
  },

  async boss_track(args, ctx) {
    const env = envOf(ctx);
    const action = args.action || (args.ids && args.status ? 'mark' : args.file || args.statuses ? 'import' : 'stats');
    if (action === 'mark') {
      return markJobStatus(args.ids || [], String(args.status || ''), { note: args.note, env });
    }
    if (action === 'import') {
      const payload = args.file ? JSON.parse(readFileSync(String(args.file), 'utf8')) : args.statuses;
      return importStatuses(payload, { env });
    }
    const tracker = loadTracker(env);
    const stats = getTrackerStats(tracker);
    if (action === 'list') {
      return {
        stats,
        items: listTrackedJobs(tracker, { status: args.status || null, limit: args.limit || 50 }),
      };
    }
    return { stats };
  },

  async boss_export(args, ctx) {
    const env = envOf(ctx);
    let jobs = [];
    let rejected = [];
    if (args.input) {
      ({ jobs, rejected } = readJobsPayload(args.input));
    } else if (Array.isArray(args.jobs)) {
      jobs = args.jobs;
      rejected = Array.isArray(args.rejected) ? args.rejected : [];
    } else {
      throw new Error('请传入 input 文件路径或 jobs 数组');
    }
    const outDir = args.outDir || reportsDir(new Date().toISOString().replace(/[:.]/g, '-'), env);
    const report = ((ctx.report && ctx.report.export) || exportReport)({
      outDir,
      prefs: (ctx.prefs && ctx.prefs.load ? ctx.prefs.load : () => loadPrefs(env))(),
      jobs,
      rejected,
      evaluation: args.evaluation || {},
      generatedAt: new Date().toISOString().slice(0, 10),
    });
    const reportDir = dirname(report);
    return {
      report,
      htmlReport: join(reportDir, 'report.html'),
      jsonReport: join(reportDir, 'report.json'),
      count: jobs.length,
      rejectedCount: rejected.length,
    };
  },

  async boss_apply_plan(args, ctx) {
    const env = envOf(ctx);
    if (!args.input) throw new Error('input 不能为空');
    const { jobs, evaluation: fileEval } = readJobsPayload(args.input);
    return planApply({
      jobs,
      evaluation: args.evaluation || fileEval,
      minScore: args.minScore ?? null,
      limit: args.limit ?? 10,
      env,
    });
  },

  async boss_apply_run(args, ctx) {
    const env = envOf(ctx);
    if (!args.input) throw new Error('input 不能为空');
    const { jobs, evaluation: fileEval } = readJobsPayload(args.input);
    const filteredJobs = Array.isArray(args.ids) && args.ids.length
      ? jobs.filter((j) => args.ids.includes(j.id))
      : jobs;
    const plan = planApply({
      jobs: filteredJobs,
      evaluation: args.evaluation || fileEval,
      greetings: args.greetings || {},
      minScore: args.minScore ?? null,
      limit: args.limit ?? 10,
      env,
    });
    if (args.confirm !== true) {
      return {
        dryRun: true,
        message: '未传入 confirm=true，仅返回预演计划，未点击任何按钮。请将清单给用户确认后再以 confirm=true 调用。',
        ...plan,
      };
    }
    if (!plan.selected.length) {
      return { dryRun: false, greetedCount: 0, totalAttempted: 0, aborted: false, ...plan };
    }
    const chromePath = args.chrome || requireChrome(ctx);
    const session = await openSession({ chromePath, env });
    try {
      const cookies = await readCookies(session.port);
      if (!hasLoginCookie(cookies)) throw new Error('未检测到登录态：先调用 boss_login 完成登录');
      return await executeApply({ cdp: session.cdp, candidates: plan.selected, env });
    } finally {
      session.cdp.close();
    }
  },

  async boss_chat_inbox(args, ctx) {
    const env = envOf(ctx);
    const chromePath = args.chrome || requireChrome(ctx);
    const session = await openSession({ chromePath, env, url: 'https://www.zhipin.com/web/geek/chat' });
    try {
      const cookies = await readCookies(session.port);
      if (!hasLoginCookie(cookies)) throw new Error('未检测到登录态：先调用 boss_login 完成登录');
      return await fetchInbox({
        cdp: session.cdp,
        unreadOnly: args.unreadOnly === true,
        limit: args.limit ?? 20,
        env,
      });
    } finally {
      session.cdp.close();
    }
  },

  async boss_chat_thread(args, ctx) {
    const env = envOf(ctx);
    const chromePath = args.chrome || requireChrome(ctx);
    const session = await openSession({ chromePath, env, url: 'https://www.zhipin.com/web/geek/chat' });
    try {
      const cookies = await readCookies(session.port);
      if (!hasLoginCookie(cookies)) throw new Error('未检测到登录态：先调用 boss_login 完成登录');
      return await readThread({
        cdp: session.cdp,
        bossName: args.bossName || '',
        company: args.company || '',
        index: args.index ?? null,
      });
    } finally {
      session.cdp.close();
    }
  },

  async boss_chat_reply(args, ctx) {
    const env = envOf(ctx);
    const chromePath = args.chrome || requireChrome(ctx);
    const session = await openSession({ chromePath, env, url: 'https://www.zhipin.com/web/geek/chat' });
    try {
      const cookies = await readCookies(session.port);
      if (!hasLoginCookie(cookies)) throw new Error('未检测到登录态：先调用 boss_login 完成登录');
      return await sendChatReply({
        cdp: session.cdp,
        bossName: args.bossName || '',
        company: args.company || '',
        index: args.index ?? null,
        text: args.text || '',
        confirm: args.confirm === true,
        confirmHandoff: args.confirmHandoff === true,
        env,
      });
    } finally {
      session.cdp.close();
    }
  },
};

function envelope(id, result) {
  return { jsonrpc: '2.0', id, result };
}

function errorEnvelope(id, code, message) {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

export async function handleMessage(msg, ctx = {}) {
  const id = msg?.id ?? null;
  switch (msg?.method) {
    case 'initialize':
      return envelope(id, {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: 'dsh-boss-job', version: pkg.version },
      });
    case 'notifications/initialized':
      return null;
    case 'ping':
      return envelope(id, {});
    case 'tools/list':
      return envelope(id, { tools: TOOLS });
    case 'tools/call': {
      const name = msg.params?.name;
      const handler = MCP_TOOL_HANDLERS[name];
      if (!handler) return errorEnvelope(id, -32602, `未知工具：${name}`);
      try {
        const result = await handler(msg.params?.arguments || {}, ctx);
        return envelope(id, { content: [{ type: 'text', text: JSON.stringify(result) }] });
      } catch (err) {
        return envelope(id, {
          content: [{ type: 'text', text: JSON.stringify({ error: err.message }) }],
          isError: true,
        });
      }
    }
    default:
      return errorEnvelope(id, -32601, `Method not found: ${msg?.method}`);
  }
}

/** Line-delimited JSON-RPC over stdio, processed serially. */
export function startStdio({ input = process.stdin, output = process.stdout, ctx = {} } = {}) {
  const rl = createInterface({ input, terminal: false });
  let chain = Promise.resolve();
  rl.on('line', (line) => {
    const text = line.trim();
    if (!text) return;
    chain = chain
      .then(async () => {
        let msg;
        try {
          msg = JSON.parse(text);
        } catch {
          output.write(JSON.stringify(errorEnvelope(null, -32700, 'Parse error')) + '\n');
          return;
        }
        const response = await handleMessage(msg, ctx);
        if (response) output.write(JSON.stringify(response) + '\n');
      })
      .catch((err) => {
        output.write(JSON.stringify(errorEnvelope(null, -32603, err.message)) + '\n');
      });
  });
  return rl;
}

export { MCP_TOOL_HANDLERS, join };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startStdio({});
}
