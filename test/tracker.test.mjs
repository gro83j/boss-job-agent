import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getTrackerStats, importStatuses, listTrackedJobs, loadTracker, markJobStatus, recordSeen } from '../src/core/tracker.mjs';

test('recordSeen 首次标记为新岗位，第二次识别为已看并保留用户标记状态', () => {
  const env = { BOSS_JOB_HOME: mkdtempSync(join(tmpdir(), 'bj-trk-')) };
  const job1 = { id: 'j1', title: '产品经理', company: '甲公司', salaryRaw: '15-20K', city: '杭州' };
  const job2 = { id: 'j2', title: 'AI产品', company: '乙公司', salaryRaw: '18-25K', city: '上海' };

  const r1 = recordSeen([job1], env, { now: '2026-11-28T01:00:00.000Z' });
  assert.equal(r1.freshCount, 1);
  assert.equal(r1.seenCount, 0);
  assert.equal(r1.annotated[0].isNew, true);

  markJobStatus(['j1'], 'applied', { note: '已发简历', env, now: '2026-11-28T02:00:00.000Z' });

  const r2 = recordSeen([job1, job2], env, { now: '2026-11-29T01:00:00.000Z' });
  assert.equal(r2.freshCount, 1);
  assert.equal(r2.seenCount, 1);
  assert.equal(r2.fresh[0].id, 'j2');
  assert.equal(r2.annotated[0].isNew, false);
  assert.equal(r2.annotated[0].trackStatus, 'applied');
});

test('importStatuses 支持导入 HTML 报告导出的状态 JSON 并统计', () => {
  const env = { BOSS_JOB_HOME: mkdtempSync(join(tmpdir(), 'bj-trk-')) };
  const res = importStatuses(
    {
      exportedAt: '2026-11-29T00:00:00.000Z',
      statuses: {
        a1: 'applied',
        a2: 'ignored',
        a3: 'interview',
        bad: 'unknown_status',
      },
    },
    { env },
  );
  assert.equal(res.updatedCount, 3);
  assert.equal(res.skippedCount, 1);

  const tracker = loadTracker(env);
  const stats = getTrackerStats(tracker);
  assert.equal(stats.total, 3);
  assert.equal(stats.applied, 1);
  assert.equal(stats.ignored, 1);
  assert.equal(stats.interview, 1);

  const appliedOnly = listTrackedJobs(tracker, { status: 'applied' });
  assert.equal(appliedOnly.length, 1);
  assert.equal(appliedOnly[0].id, 'a1');
});

test('markJobStatus 拒绝非法状态', () => {
  const env = { BOSS_JOB_HOME: mkdtempSync(join(tmpdir(), 'bj-trk-')) };
  assert.throws(() => markJobStatus(['x'], 'invalid', { env }), /无效状态/);
});
