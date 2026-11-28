import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { exportReport, renderReport } from '../src/core/report.mjs';

const prefs = { cities: [{ name: '示例市' }], salary: { floor: 8000 }, directions: ['示例方向'] };
const job = {
  id: 'a',
  title: '示例岗位',
  company: '示例公司',
  salary: '8-12K·13薪',
  activeText: '今日活跃',
  url: 'https://www.zhipin.com/job_detail/a.html',
  tags: ['示例标签'],
};
const evaluation = { a: { fit: 5, reachability: 4, growth: 4, risk: 2, score: 88, reason: '动作高度重合' } };

test('报告包含主投表与链接', () => {
  const md = renderReport({ prefs, jobs: [job], evaluation, generatedAt: '2026-11-22' });
  assert.match(md, /主投/);
  assert.match(md, /示例公司/);
  assert.match(md, /https:\/\/www\.zhipin\.com\/job_detail\/a\.html/);
  assert.match(md, /88/);
});

test('5 分制下按 3.5 分划分主投与备选，并兼容 salaryRaw', () => {
  const j2 = { id: 'b', title: '备选岗位', company: '另一公司', salaryRaw: '9-11K', bossOnline: true, url: 'https://www.zhipin.com/job_detail/b.html' };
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

test('exportReport 支持 format=json 返回 json 路径', () => {
  const outDir = mkdtempSync(join(tmpdir(), 'bj-rep-'));
  const jsonPath = exportReport({ outDir, format: 'json', prefs, jobs: [job], evaluation });
  assert.match(jsonPath, /report\.json$/);
  assert.ok(existsSync(jsonPath));
});
