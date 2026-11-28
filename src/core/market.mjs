/**
 * Deterministic market statistics for Boss Zhipin search/detail results.
 * Used both in Phase 0.5 (market-backed direction probing) and Phase 3/4
 * so the host AI never has to mentally count salaries, distributions, or risk signals.
 *
 * Strictly observational: this module never filters out or modifies any job.
 */
import { parseSalary } from './detail.mjs';
import { parseActiveDays } from './filter.mjs';

const OUTSOURCING_RE = /外包|驻场|劳务派遣|人力外包|外派|OD/;
const SALES_LIKE_RE = /电销|电话销售|话务|网销|地推|陌拜|销售代表|课程顾问|招商专员|电话邀约/;
const TRAINEE_RE = /管培生|储备干部|储干|实习/;
const COMMISSION_RE = /底薪|无责|高提成|提成|保底/;
const SCHEDULE_RISK_RE = /单休|大小周|排班|倒班|夜班/;

function percentile(sorted, p) {
  if (!sorted.length) return null;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return Math.round(sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo));
}

function formatK(value) {
  if (typeof value !== 'number' || Number.isNaN(value)) return null;
  return `${(value / 1000).toFixed(1).replace(/\.0$/, '')}K`;
}

function countBy(items, getter) {
  const map = new Map();
  for (const item of items) {
    const key = String(getter(item) || '').trim() || '未注明';
    map.set(key, (map.get(key) || 0) + 1);
  }
  return Object.fromEntries([...map.entries()].sort((a, b) => b[1] - a[1]));
}

function salaryBoundsOf(job) {
  if (typeof job?.salaryMin === 'number' && typeof job?.salaryMax === 'number') {
    return { salaryMin: job.salaryMin, salaryMax: job.salaryMax };
  }
  const parsed = parseSalary(job?.salaryRaw || job?.salary || '');
  if (parsed.salaryMin !== null) return parsed;
  if (typeof job?.salaryMin === 'number') {
    return { salaryMin: job.salaryMin, salaryMax: parsed.salaryMax };
  }
  return { salaryMin: null, salaryMax: null };
}

/** Summarize one homogeneous list of jobs. */
export function summarizeGroup(jobs = []) {
  const list = Array.isArray(jobs) ? jobs : [];
  const mins = [];
  const maxs = [];
  let wideSpreadCount = 0;
  let onlineCount = 0;
  let recent3dCount = 0;

  const signals = {
    outsourcing: 0,
    salesLike: 0,
    trainee: 0,
    commissionHint: 0,
    scheduleRisk: 0,
    wideSalarySpread: 0,
  };

  for (const job of list) {
    const { salaryMin, salaryMax } = salaryBoundsOf(job);
    if (salaryMin !== null) mins.push(salaryMin);
    if (salaryMax !== null) maxs.push(salaryMax);
    if (salaryMin !== null && salaryMax !== null && salaryMin > 0 && salaryMax / salaryMin >= 2) {
      wideSpreadCount++;
    }

    const activeText = String(job?.activeText || '');
    const days = parseActiveDays(activeText);
    const isOnline = job?.bossOnline === true || days === 0;
    if (isOnline) onlineCount++;
    if (isOnline || (days !== null && days <= 3)) recent3dCount++;

    const title = String(job?.title || '');
    const company = String(job?.company || '');
    const tags = Array.isArray(job?.tags) ? job.tags.join(' ') : '';
    const jd = String(job?.jd || '');
    const surface = `${title} ${tags} ${company}`;
    const full = `${surface} ${jd}`;

    if (OUTSOURCING_RE.test(full)) signals.outsourcing++;
    if (SALES_LIKE_RE.test(surface)) signals.salesLike++;
    if (TRAINEE_RE.test(title)) signals.trainee++;
    if (COMMISSION_RE.test(surface)) signals.commissionHint++;
    if (SCHEDULE_RISK_RE.test(full)) signals.scheduleRisk++;
  }
  signals.wideSalarySpread = wideSpreadCount;

  mins.sort((a, b) => a - b);
  maxs.sort((a, b) => a - b);
  const minMedian = percentile(mins, 0.5);
  const maxMedian = percentile(maxs, 0.5);
  const minP25 = percentile(mins, 0.25);
  const maxP75 = percentile(maxs, 0.75);

  const companyCounts = countBy(list, (j) => j?.company);
  const topCompanies = Object.entries(companyCounts)
    .filter(([name]) => name !== '未注明')
    .slice(0, 5)
    .map(([name, count]) => ({ name, count }));

  return {
    count: list.length,
    salary: {
      knownCount: mins.length,
      minP25,
      minMedian,
      maxMedian,
      maxP75,
      medianRange: minMedian !== null && maxMedian !== null ? `${formatK(minMedian)}-${formatK(maxMedian)}` : '未知',
    },
    recruiter: {
      onlineCount,
      recent3dCount,
      onlineRatio: list.length ? Number((onlineCount / list.length).toFixed(2)) : 0,
    },
    expDistribution: countBy(list, (j) => j?.exp),
    degreeDistribution: countBy(list, (j) => j?.degree),
    signals,
    topCompanies,
  };
}

/**
 * Group jobs by (searchCity, searchQuery) and return per-group + overall stats.
 */
export function summarizeMarket(jobs = []) {
  const list = Array.isArray(jobs) ? jobs : [];
  const buckets = new Map();
  for (const job of list) {
    const city = String(job?.searchCity || job?.city || '未知城市').trim() || '未知城市';
    const query = String(job?.searchQuery || '全部岗位').trim() || '全部岗位';
    const key = `${city}\0${query}`;
    if (!buckets.has(key)) buckets.set(key, { city, query, jobs: [] });
    buckets.get(key).jobs.push(job);
  }
  const groups = [...buckets.values()].map(({ city, query, jobs: items }) => ({
    city,
    query,
    ...summarizeGroup(items),
  }));
  return {
    total: list.length,
    groupCount: groups.length,
    groups,
    overall: summarizeGroup(list),
  };
}

function topEntriesText(dist, limit = 3) {
  const entries = Object.entries(dist || {}).filter(([k]) => k !== '未注明').slice(0, limit);
  if (!entries.length) return '未知';
  return entries.map(([k, v]) => `${k}(${v})`).join(' / ');
}

function signalText(signals = {}) {
  const notes = [];
  if (signals.outsourcing) notes.push(`外包/派遣 ${signals.outsourcing}`);
  if (signals.salesLike) notes.push(`销售类 ${signals.salesLike}`);
  if (signals.trainee) notes.push(`管培/实习 ${signals.trainee}`);
  if (signals.wideSalarySpread) notes.push(`薪资跨度≥2倍 ${signals.wideSalarySpread}`);
  if (signals.scheduleRisk) notes.push(`单休/大小周 ${signals.scheduleRisk}`);
  return notes.length ? notes.join('，') : '无明显异常';
}

/** Render a human-readable Markdown summary for CLI output or direction-notes.md. */
export function formatMarketSummary(summary) {
  if (!summary || !summary.total) {
    return '暂无可统计的岗位数据。';
  }
  const lines = [
    `共统计 ${summary.total} 条岗位（${summary.groupCount} 组城市×方向）：`,
    '',
    '| 城市 | 方向词 | 岗位数 | 薪资中位数 | 在线占比 | 主要经验门槛 | 主要学历 | 风险信号提示 |',
    '| --- | --- | ---: | --- | ---: | --- | --- | --- |',
  ];
  for (const g of summary.groups) {
    const ratio = `${Math.round((g.recruiter?.onlineRatio || 0) * 100)}%`;
    lines.push(
      `| ${g.city} | ${g.query} | ${g.count} | ${g.salary.medianRange} | ${ratio} | ${topEntriesText(g.expDistribution, 2)} | ${topEntriesText(g.degreeDistribution, 2)} | ${signalText(g.signals)} |`,
    );
  }
  lines.push(
    '',
    '注：以上统计仅基于当前抓取页的客观计数，不做任何自动剔除；薪资跨度过大或外包/销售占比偏高时，建议结合 JD 正文二次核实。',
  );
  return lines.join('\n');
}
