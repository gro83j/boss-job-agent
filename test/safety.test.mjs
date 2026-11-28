import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  classifyMessage,
  detectRiskState,
  getDailyUsage,
  HARD_MAX_DAILY_GREETS,
  recordGreetUsage,
  recordReplyUsage,
  updateSafetyConfig,
} from '../src/core/safety.mjs';

test('每日安全配额统计、累加与硬顶限制生效', () => {
  const env = { BOSS_JOB_HOME: mkdtempSync(join(tmpdir(), 'bj-safe-')) };
  const day = '2026-11-29T08:00:00.000Z';

  const init = getDailyUsage(env, day);
  assert.equal(init.greets, 0);
  assert.equal(init.maxDailyGreets, 30);

  updateSafetyConfig({ maxDailyGreets: 999, maxDailyReplies: 20, minScore: 4.0 }, env);
  const capped = getDailyUsage(env, day);
  assert.equal(capped.maxDailyGreets, HARD_MAX_DAILY_GREETS);
  assert.equal(capped.maxDailyReplies, 20);
  assert.equal(capped.minScore, 4.0);

  const afterGreet = recordGreetUsage(3, env, day);
  assert.equal(afterGreet.greets, 3);
  assert.equal(afterGreet.remainingGreets, HARD_MAX_DAILY_GREETS - 3);

  const afterReply = recordReplyUsage(2, env, day);
  assert.equal(afterReply.replies, 2);
  assert.equal(afterReply.remainingReplies, 18);
});

test('detectRiskState 准确识别验证码、当日上限与登录失效', () => {
  assert.equal(detectRiskState({ body: '请完成安全验证后继续' }).type, 'captcha');
  assert.equal(detectRiskState({ href: 'https://www.zhipin.com/web/user/security-check' }).type, 'captcha');
  assert.equal(detectRiskState({ body: '今日沟通人数已达上限，明天再试' }).type, 'daily_limit');
  assert.equal(detectRiskState({ body: '登录后查看更多岗位' }).type, 'login_required');
  assert.equal(detectRiskState({ body: '岗位职责：负责产品设计', href: 'https://www.zhipin.com/job_detail/a.html' }).risk, false);
});

test('classifyMessage 强制拦截面试、谈薪、要微信、单休与不合适', () => {
  assert.equal(classifyMessage('方便明天下午两点腾讯会议初试吗？').needsHuman, true);
  assert.equal(classifyMessage('方便明天下午两点腾讯会议初试吗？').category, 'interview');

  assert.equal(classifyMessage('请问您目前薪资和期望薪资是多少？').needsHuman, true);
  assert.equal(classifyMessage('请问您目前薪资和期望薪资是多少？').category, 'salary');

  assert.equal(classifyMessage('方便加个微信沟通吗？').needsHuman, true);
  assert.equal(classifyMessage('方便加个微信沟通吗？').category, 'contact_or_privacy');

  assert.equal(classifyMessage('这个岗位是大小周且驻场外包合同，能接受吗').needsHuman, true);
  assert.equal(classifyMessage('感谢关注，该岗位目前暂不匹配').needsHuman, true);

  const resumeReq = classifyMessage('您好，方便发一份附件简历看看吗？');
  assert.equal(resumeReq.needsHuman, false);
  assert.equal(resumeReq.category, 'resume_request');

  const routine = classifyMessage('您好，目前还在看机会吗？最快什么时候能到岗？');
  assert.equal(routine.needsHuman, false);
  assert.equal(routine.category, 'routine');
});
