import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { executeApply, planApply } from '../src/core/apply.mjs';
import { loadTracker, markJobStatus } from '../src/core/tracker.mjs';
import { getDailyUsage } from '../src/core/safety.mjs';

test('planApply 自动去重已投/忽略岗位、按评分过滤并按配额截断', () => {
  const env = { BOSS_JOB_HOME: mkdtempSync(join(tmpdir(), 'bj-app-')) };
  markJobStatus(['done1'], 'applied', { env });
  markJobStatus(['ign1'], 'ignored', { env });

  const jobs = [
    { id: 'done1', title: '已投岗位', company: 'A', salary: '15-20K' },
    { id: 'ign1', title: '忽略岗位', company: 'B', salary: '15-20K' },
    { id: 'low1', title: '低分岗位', company: 'C', salary: '10-12K' },
    { id: 'ok1', title: '主投一', company: 'D', salary: '15-22K' },
    { id: 'ok2', title: '主投二', company: 'E', salary: '16-24K' },
  ];
  const evaluation = {
    done1: { score: 4.8 },
    ign1: { score: 4.5 },
    low1: { score: 2.5 },
    ok1: { score: 4.2, greeting: '您好，匹配主投一' },
    ok2: { score: 4.6, greeting: '您好，匹配主投二' },
  };

  const plan = planApply({ jobs, evaluation, minScore: 3.5, limit: 1, env });
  assert.equal(plan.selectedCount, 1);
  assert.equal(plan.selected[0].id, 'ok2');
  assert.equal(plan.selected[0].greeting, '您好，匹配主投二');
  assert.equal(plan.skippedCount, 4);
});

test('executeApply 跳过已沟通过的岗位，成功发送定制开场白并更新 tracker 与配额', async () => {
  const env = { BOSS_JOB_HOME: mkdtempSync(join(tmpdir(), 'bj-exec-')) };
  const fakeCdp = { send: async () => ({}) };
  let call = 0;

  const res = await executeApply({
    cdp: fakeCdp,
    candidates: [
      { id: 'old1', title: '老岗位', company: '甲', greeting: 'hi' },
      { id: 'new1', title: '新岗位', company: '乙', greeting: '您好，很有兴趣' },
    ],
    env,
    delay: async () => {},
    postClickDelay: async () => {},
    inspectDetail: async () => {
      call++;
      if (call === 1) {
        return { href: 'https://www.zhipin.com/job_detail/old1.html', hasJd: true, found: true, label: '继续沟通', isFriend: 'true', body: '' };
      }
      return { href: 'https://www.zhipin.com/job_detail/new1.html', hasJd: true, found: true, label: '立即沟通', isFriend: 'false', body: '' };
    },
    clickStartChat: async () => ({ clicked: true }),
    inspectAfterClick: async () => ({ href: 'https://www.zhipin.com/web/geek/chat', body: '聊天窗口' }),
    sendGreeting: async () => ({ sent: true, hasEditor: true }),
  });

  assert.equal(res.aborted, false);
  assert.equal(res.greetedCount, 1);
  assert.equal(res.results[0].status, 'already_greeted');
  assert.equal(res.results[1].status, 'greeted_custom');
  assert.equal(getDailyUsage(env).greets, 1);
  assert.equal(loadTracker(env).jobs.new1.status, 'applied');
});

test('executeApply 遇到今日沟通上限立刻熔断停止', async () => {
  const env = { BOSS_JOB_HOME: mkdtempSync(join(tmpdir(), 'bj-lim-')) };
  const fakeCdp = { send: async () => ({}) };

  const res = await executeApply({
    cdp: fakeCdp,
    candidates: [
      { id: 'j1', title: '一', company: 'A', greeting: '' },
      { id: 'j2', title: '二', company: 'B', greeting: '' },
    ],
    env,
    delay: async () => {},
    postClickDelay: async () => {},
    inspectDetail: async () => ({ href: 'https://www.zhipin.com/job_detail/j1.html', hasJd: true, found: true, label: '立即沟通', isFriend: '', body: '' }),
    clickStartChat: async () => ({ clicked: true }),
    inspectAfterClick: async () => ({ href: 'https://www.zhipin.com/job_detail/j1.html', body: '今日沟通人数已达上限，请明天再试' }),
  });

  assert.equal(res.aborted, true);
  assert.match(res.abortReason, /上限/);
  assert.equal(res.greetedCount, 0);
});
