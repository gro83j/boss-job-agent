import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { exportReport, renderReport } from '../src/core/report.mjs';
import { renderHtmlReport } from '../src/core/report-html.mjs';

const prefs = { cities: [{ name: '示例市' }], salary: { floor: 8000 }, directions: ['示例方向'] };
const job = {
  id: 'a',
  title: '示例岗位',
  company: '示例公司',
  salary: '8-12K·13薪',
  activeText: '今日活跃',
  url: '[https://www.zhipin.com/job_detail/a.html](https://www.zhipin.com/job_detail/a.html)',
  tags: ['示例标签'],
  jd: '负责产品规划与跨部门协作',
};
const evaluation = {
  a: {
    fit: 5,
    reachability: 4,
    growth: 4,
    risk: 2,
    score: 88,
    reason: '动作高度重合',
    missingSkills: ['SQL 进阶'],
    greeting: '您好，我有 3 年相关经验，想进一步沟通。',
  },
};

test('报告包含主投表、链接、短板提示与定制开场白', () => {
  const md = renderReport({ prefs, jobs: [job], evaluation, generatedAt: '2026-11-22' });
  assert.match(md, /主投/);
  assert.match(md, /示例公司/);
  assert.match(md, /https:\/\/www\.zhipin\.com\/job_detail\/a\.html/);
  assert.match(md, /88/);
  assert.match(md, /SQL 进阶/);
  assert.match(md, /我有 3 年相关经验/);
});

test('5 分制下按 3.5 分划分主投与备选，并兼容 salaryRaw', () => {
  const j2 = { id: 'b', title: '备选岗位', company: '另一公司', salaryRaw: '9-11K', bossOnline: true, url: '[https://www.zhipin.com/job_detail/b.html](https://www.zhipin.com/job_detail/b.html)' };
  const md = renderReport({
    prefs,
    jobs: [job, j2],
    evaluation: {
      a: { score: 4.2, risk: 1, reason: '很合适' },
      b: { score: 2.8, risk: 3, reason: '略偏差' },
    },
    generatedAt: '2026-11-28',
  });
  assert.match(md, /## 主投（1）/);
  assert.match(md, /## 备选（1）/);
  assert.match(md, /9-11K/);
  assert.match(md, /在线/);
});

test('未评分岗位降级并标注', () => {
  const md = renderReport({ prefs, jobs: [job], evaluation: {}, generatedAt: '2026-11-22' });
  assert.match(md, /未评分/);
});

test('renderHtmlReport 生成零依赖单文件网页并安全转义 </script>', () => {
  const evilJob = { ...job, jd: '恶意测试 </script><script>alert(1)</script>' };
  const html = renderHtmlReport({
    prefs,
    main: [{ job: evilJob, ev: evaluation.a }],
    rest: [],
    rejected: [],
    generatedAt: '2026-11-29',
  });
  assert.match(html, /<!DOCTYPE html>/);
  assert.match(html, /id="report-data"/);
  assert.ok(!html.includes('</script><script>alert(1)</script>'));
  assert.match(html, /\\u003c\/script\\u003e/);
});

test('exportReport 同时写出 report.md、report.html 与 report.json', () => {
  const outDir = mkdtempSync(join(tmpdir(), 'bj-rep-'));
  const mdPath = exportReport({ outDir, prefs, jobs: [job], evaluation });
  assert.match(mdPath, /report\.md$/);
  assert.ok(existsSync(join(outDir, 'report.md')));
  assert.ok(existsSync(join(outDir, 'report.html')));
  assert.ok(existsSync(join(outDir, 'report.json')));

  const html = readFileSync(join(outDir, 'report.html'), 'utf8');
  assert.match(html, /boss-job-agent 筛选报告/);

  const htmlPath = exportReport({ outDir, format: 'html', prefs, jobs: [job], evaluation });
  assert.match(htmlPath, /report\.html$/);
  const jsonPath = exportReport({ outDir, format: 'json', prefs, jobs: [job], evaluation });
  assert.match(jsonPath, /report\.json$/);
});
