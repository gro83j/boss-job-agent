import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleMessage, TOOLS } from '../src/mcp.mjs';

test('直接运行 src/mcp.mjs 能作为 stdio server 响应 initialize', async () => {
  const child = spawn(process.execPath, [fileURLToPath(new URL('../src/mcp.mjs', import.meta.url))], {
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  const out = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), 5000);
    let data = '';
    child.stdout.on('data', (chunk) => {
      data += chunk;
      if (data.includes('\n')) {
        clearTimeout(timer);
        child.kill();
        resolve(data);
      }
    });
    child.on('error', reject);
    child.stdin.write('{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}\n');
  });
  assert.match(out, /"protocolVersion":"2024-11-05"/);
});

test('initialize 返回协议版本与 tools 能力', async () => {
  const r = await handleMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }, {});
  assert.equal(r.result.protocolVersion, '2024-11-05');
  assert.ok(r.result.capabilities.tools);
});

test('tools/list 含 11 个工具（含 boss_filter / boss_resume_* / boss_track）', async () => {
  const r = await handleMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, {});
  assert.equal(r.result.tools.length, TOOLS.length);
  assert.equal(TOOLS.length, 11);
  for (const name of ['boss_filter', 'boss_resume_get', 'boss_resume_set', 'boss_track']) {
    assert.ok(r.result.tools.some((t) => t.name === name));
  }
  assert.ok(r.result.tools.every((t) => t.inputSchema));
});

test('未知方法返回 -32601', async () => {
  const r = await handleMessage({ jsonrpc: '2.0', id: 3, method: 'nope' }, {});
  assert.equal(r.error.code, -32601);
});

test('tools/call 包装文本结果', async () => {
  const r = await handleMessage(
    { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'boss_prefs_get', arguments: {} } },
    { prefs: { load: () => ({ salary: { floor: 8000 } }) } },
  );
  assert.equal(r.result.content[0].type, 'text');
  assert.match(r.result.content[0].text, /8000/);
});

test('boss_resume_set/get 与 boss_track 完整工作', async () => {
  const home = mkdtempSync(join(tmpdir(), 'bj-mcp-rt-'));
  const env = { BOSS_JOB_HOME: home };

  const setRes = await handleMessage(
    {
      jsonrpc: '2.0',
      id: 10,
      method: 'tools/call',
      params: {
        name: 'boss_resume_set',
        arguments: {
          resume: '# 候选人\n擅长数据分析',
          qa: { availability: '随时到岗', highlights: ['效率提升 40%'] },
        },
      },
    },
    { env },
  );
  const saved = JSON.parse(setRes.result.content[0].text);
  assert.ok(saved.resumeFile);
  assert.ok(saved.qaFile);

  const getRes = await handleMessage(
    { jsonrpc: '2.0', id: 11, method: 'tools/call', params: { name: 'boss_resume_get', arguments: {} } },
    { env },
  );
  const profile = JSON.parse(getRes.result.content[0].text);
  assert.equal(profile.hasResume, true);
  assert.equal(profile.qa.availability, '随时到岗');

  const markRes = await handleMessage(
    {
      jsonrpc: '2.0',
      id: 12,
      method: 'tools/call',
      params: { name: 'boss_track', arguments: { action: 'mark', status: 'applied', ids: ['j100'] } },
    },
    { env },
  );
  assert.equal(JSON.parse(markRes.result.content[0].text).count, 1);

  const statsRes = await handleMessage(
    { jsonrpc: '2.0', id: 13, method: 'tools/call', params: { name: 'boss_track', arguments: { action: 'stats' } } },
    { env },
  );
  assert.equal(JSON.parse(statsRes.result.content[0].text).stats.applied, 1);
});

test('boss_filter 与 boss_export 支持基于 input 文件路径串联并生成 HTML 报告', async () => {
  const home = mkdtempSync(join(tmpdir(), 'bj-mcp-'));
  const env = { BOSS_JOB_HOME: home };
  const searchFile = join(home, 'search.json');
  writeFileSync(
    searchFile,
    JSON.stringify([
      { id: 'ok1', title: '产品经理', salaryRaw: '15-20K', city: '杭州', company: '好公司', url: '[https://www.zhipin.com/job_detail/ok1.html](https://www.zhipin.com/job_detail/ok1.html)' },
      { id: 'no1', title: '产品经理', salaryRaw: '6-8K', city: '杭州', company: '低薪公司', url: '[https://www.zhipin.com/job_detail/no1.html](https://www.zhipin.com/job_detail/no1.html)' },
    ]),
  );

  const filterRes = await handleMessage(
    {
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: { name: 'boss_filter', arguments: { input: searchFile } },
    },
    { env, prefs: { load: () => ({ cities: [{ name: '杭州' }], salary: { floor: 10000 } }) } },
  );
  const filtered = JSON.parse(filterRes.result.content[0].text);
  assert.equal(filtered.keptCount, 1);
  assert.equal(filtered.rejectedCount, 1);
  assert.ok(filtered.file);

  const exportRes = await handleMessage(
    {
      jsonrpc: '2.0',
      id: 6,
      method: 'tools/call',
      params: {
        name: 'boss_export',
        arguments: {
          input: filtered.file,
          evaluation: {
            ok1: { fit: 5, reachability: 4, growth: 4, risk: 1, score: 4.5, reason: '匹配度高', greeting: '您好，想了解该岗位。' },
          },
        },
      },
    },
    { env, prefs: { load: () => ({ cities: [{ name: '杭州' }], salary: { floor: 10000 } }) } },
  );
  const exported = JSON.parse(exportRes.result.content[0].text);
  assert.equal(exported.count, 1);
  assert.equal(exported.rejectedCount, 1);
  assert.ok(existsSync(exported.htmlReport));
  const md = readFileSync(exported.report, 'utf8');
  assert.match(md, /4\.5 · 匹配度高/);
  assert.match(md, /低薪公司/);
});
