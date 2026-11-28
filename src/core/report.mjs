import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderHtmlReport } from './report-html.mjs';

const esc = (value) => String(value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
const riskText = (risk) => (typeof risk === 'number' ? `${risk}/5` : '未评分');

function jobRow({ job, ev }) {
  const match = ev ? `${ev.score} · ${esc(ev.reason || '')}` : '未评分';
  const salary = esc(job.salary || job.salaryRaw || '未知');
  const active = esc(job.activeText || (job.bossOnline === true ? '在线' : '未知'));
  return `| ${esc(job.company)} | ${esc(job.title)} | ${salary} | ${active} | ${match} | ${riskText(ev?.risk)} | [打开](${job.url}) |`;
}

function table(rows) {
  return [
    '| 公司 | 岗位 | 薪资 | 活跃 | 匹配点 | 风险 | 链接 |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...rows,
  ].join('\n');
}

export function splitMainAndRest(scored) {
  const numericScores = scored
    .map((s) => s.ev?.score)
    .filter((v) => typeof v === 'number' && !Number.isNaN(v));
  if (!numericScores.length) {
    return { main: scored.slice(0, 8), rest: scored.slice(8) };
  }
  const maxScore = Math.max(...numericScores);
  // Supports both the standard 5-point rubric (threshold 3.5) and legacy 100-point scores (threshold 70).
  const threshold = maxScore > 5 ? 70 : 3.5;
  const main = [];
  const rest = [];
  for (const item of scored) {
    const score = item.ev?.score;
    if (typeof score === 'number' && score >= threshold && main.length < 8) {
      main.push(item);
    } else {
      rest.push(item);
    }
  }
  return { main, rest };
}

function greetingBlocks(items) {
  const withNotes = items.filter(({ ev }) => ev && (ev.greeting || (Array.isArray(ev.missingSkills) && ev.missingSkills.length)));
  if (!withNotes.length) return [];
  const out = ['', '### 主投定制打招呼话术与短板提示', ''];
  for (const { job, ev } of withNotes) {
    out.push(`#### ${esc(job.title)} @ ${esc(job.company)}（${esc(job.salary || job.salaryRaw || '未知')}）`);
    if (Array.isArray(ev.missingSkills) && ev.missingSkills.length) {
      out.push(`- **简历待补短板**：${ev.missingSkills.map(esc).join('、')}`);
    }
    if (ev.greeting) {
      out.push(`- **建议开场白**：`);
      out.push(`  > ${String(ev.greeting).replace(/\r?\n/g, '\n  > ').trim()}`);
    }
    out.push('');
  }
  return out;
}

export function renderReport({
  prefs = {},
  jobs = [],
  evaluation = {},
  rejected = [],
  generatedAt = new Date().toISOString().slice(0, 10),
}) {
  const scored = jobs.map((job, index) => ({ job, ev: evaluation[job.id], index }));
  scored.sort((a, b) => (b.ev?.score ?? -1) - (a.ev?.score ?? -1) || a.index - b.index);
  const { main, rest } = splitMainAndRest(scored);

  const cities = (prefs.cities || []).map((c) => (typeof c === 'string' ? c : c.name)).filter(Boolean).join('、') || '未设置';
  const directions = (prefs.directions || []).join('、') || '未设置';
  const floor = prefs.salary?.floor ?? '未设置';
  const ceiling = prefs.salary?.ceiling;
  const months = prefs.experienceMonths ?? '未填写';

  const lines = [
    '# boss-job-agent 筛选报告',
    '',
    `生成时间：${generatedAt}`,
    '',
    '## 偏好摘要',
    '',
    `- 城市：${cities}`,
    `- 薪资下限：${floor}`,
    ...(ceiling ? [`- 薪资上限（下限达到即剔除）：${ceiling}`] : []),
    `- 方向：${directions}`,
    `- 经验：${months} 个月`,
    '',
    `## 主投（${main.length}）`,
    '',
    main.length ? table(main.map(jobRow)) : '无。',
    ...greetingBlocks(main),
    '',
  ];

  if (rest.length) {
    lines.push(`## 备选（${rest.length}）`, '', table(rest.map(jobRow)), '');
  }

  lines.push('## 剔除摘要', '');
  if (rejected.length) {
    lines.push(`硬筛剔除了 ${rejected.length} 个岗位，前 10 条：`, '');
    for (const item of rejected.slice(0, 10)) {
      lines.push(`- ${esc(item.job?.title)} @ ${esc(item.job?.company)}：${esc((item.reasons || []).join('；'))}`);
    }
  } else {
    lines.push('本报告基于已通过硬筛的岗位；剔除明细可运行 `dsh-boss-job filter` 或 `boss_filter` 查看。');
  }

  lines.push(
    '',
    '---',
    '免责声明：',
    '1. 数据来自 Boss 直聘公开页面，仅用于个人求职筛选，请遵守平台条款与 robots 约定。',
    '2. 评分与打招呼话术由宿主 AI 依据 JD 与本地简历生成，可能存在误判，投递前请自行核对岗位详情。',
    '3. 本版本严格只读，不自动打招呼、不投递、不修改账号状态。',
    '',
  );
  return lines.join('\n');
}

export function exportReport({ outDir, format = 'md', ...data }) {
  mkdirSync(outDir, { recursive: true });
  const generatedAt = data.generatedAt || new Date().toISOString().slice(0, 10);
  const jobs = data.jobs || [];
  const evaluation = data.evaluation || {};
  const rejected = data.rejected || [];
  const prefs = data.prefs || {};

  const scored = jobs.map((job, index) => ({ job, ev: evaluation[job.id], index }));
  scored.sort((a, b) => (b.ev?.score ?? -1) - (a.ev?.score ?? -1) || a.index - b.index);
  const { main, rest } = splitMainAndRest(scored);

  const md = renderReport({ prefs, jobs, evaluation, rejected, generatedAt });
  const html = renderHtmlReport({ prefs, main, rest, rejected, generatedAt });
  const mdPath = join(outDir, 'report.md');
  const htmlPath = join(outDir, 'report.html');
  const jsonPath = join(outDir, 'report.json');

  writeFileSync(mdPath, md, 'utf8');
  writeFileSync(htmlPath, html, 'utf8');
  writeFileSync(
    jsonPath,
    JSON.stringify({ generatedAt, evaluation, jobs, rejected }, null, 2) + '\n',
    'utf8',
  );
  if (format === 'json') return jsonPath;
  if (format === 'html') return htmlPath;
  return mdPath;
}
