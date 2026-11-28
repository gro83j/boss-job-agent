import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { normalizeInboxItem, sendChatReply } from '../src/core/chat.mjs';
import { getDailyUsage } from '../src/core/safety.mjs';

test('normalizeInboxItem 映射同源 API 字段并自动附带分流结论', () => {
  const item = normalizeInboxItem(
    {
      encryptBossId: 'boss1',
      encryptJobId: 'job1',
      name: '王女士',
      title: 'HRBP',
      brandName: '示例科技',
      lastMsg: '方便约明天下午视频面试吗？',
      lastTime: '14:20',
      unreadMsgCount: 2,
    },
    0,
  );
  assert.equal(item.bossId, 'boss1');
  assert.equal(item.jobId, 'job1');
  assert.equal(item.unreadCount, 2);
  assert.equal(item.triage.needsHuman, true);
  assert.equal(item.triage.category, 'interview');
});

test('sendChatReply 默认预演不发送，敏感议题强制拦截，常规消息 confirm=true 后落盘审计日志', async () => {
  const env = { BOSS_JOB_HOME: mkdtempSync(join(tmpdir(), 'bj-chat-')) };

  // 1. Sensitive interview topic is hard-blocked even when confirm=true
  const blocked = await sendChatReply({
    cdp: {},
    bossName: '王女士',
    text: '好的明天下午两点见',
    confirm: true,
    env,
    readThreadImpl: async () => ({
      latestHrMessage: '明天下午两点方便视频面试吗？',
      triage: { category: 'interview', needsHuman: true, reason: '涉及「面试邀约/时间确认」，必须由真人接管决策' },
    }),
  });
  assert.equal(blocked.sent, false);
  assert.equal(blocked.blockedByHandoff, true);

  // 2. Routine message without confirm stays dry-run
  const dry = await sendChatReply({
    cdp: {},
    bossName: '李先生',
    text: '您好，目前离职状态，一周内可到岗。',
    confirm: false,
    env,
    readThreadImpl: async () => ({
      latestHrMessage: '您好，目前还在看机会吗？',
      triage: { category: 'routine', needsHuman: false, reason: '常规寒暄' },
    }),
  });
  assert.equal(dry.sent, false);
  assert.equal(dry.dryRun, true);

  // 3. Routine message with confirm=true sends, updates quota & writes reply-log.jsonl
  const sent = await sendChatReply({
    cdp: {},
    bossName: '李先生',
    company: '示例公司',
    text: '您好，目前离职状态，一周内可到岗。',
    confirm: true,
    env,
    readThreadImpl: async () => ({
      latestHrMessage: '您好，目前还在看机会吗？',
      triage: { category: 'routine', needsHuman: false, reason: '常规寒暄' },
    }),
    sendExprImpl: async () => ({ sent: true, href: 'https://www.zhipin.com/web/geek/chat', body: '' }),
  });
  assert.equal(sent.sent, true);
  assert.equal(getDailyUsage(env).replies, 1);
  assert.ok(existsSync(sent.logFile));
  assert.match(readFileSync(sent.logFile, 'utf8'), /一周内可到岗/);
});
