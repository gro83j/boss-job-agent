import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_QA, loadCandidateProfile, loadQa, loadResume, mergeQa, saveQa, saveResume } from '../src/core/resume.mjs';

test('无简历与问答底稿时返回空安全默认值', () => {
  const env = { BOSS_JOB_HOME: mkdtempSync(join(tmpdir(), 'bj-res-')) };
  assert.equal(loadResume(env), '');
  assert.deepEqual(loadQa(env), DEFAULT_QA);
  const profile = loadCandidateProfile(env);
  assert.equal(profile.hasResume, false);
  assert.equal(profile.hasQa, false);
});

test('saveResume 与 saveQa 读写正常且中文不乱码', () => {
  const env = { BOSS_JOB_HOME: mkdtempSync(join(tmpdir(), 'bj-res-')) };
  saveResume('# 张三\n- 3 年 B 端产品经理经验\r\n- 主导 CRM 重构', env);
  saveQa({ currentStatus: '离职随时到岗', highlights: ['主导 0-1 上线'], customFaq: { 出差: '短期可接受' } }, env);

  const profile = loadCandidateProfile(env);
  assert.equal(profile.hasResume, true);
  assert.equal(profile.hasQa, true);
  assert.match(profile.resume, /主导 CRM 重构/);
  assert.equal(profile.qa.currentStatus, '离职随时到岗');
  assert.deepEqual(profile.qa.highlights, ['主导 0-1 上线']);
  assert.equal(profile.qa.customFaq['出差'], '短期可接受');
});

test('mergeQa 对 highlights/bottomLines 去重并合并 customFaq', () => {
  const merged = mergeQa(
    { ...DEFAULT_QA, highlights: ['A'], bottomLines: ['双休'], customFaq: { q1: 'a1' } },
    { highlights: ['A', 'B'], bottomLines: ['双休', '不外包'], customFaq: { q2: 'a2' } },
  );
  assert.deepEqual(merged.highlights, ['A', 'B']);
  assert.deepEqual(merged.bottomLines, ['双休', '不外包']);
  assert.deepEqual(merged.customFaq, { q1: 'a1', q2: 'a2' });
});
