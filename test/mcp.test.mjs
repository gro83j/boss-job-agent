import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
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

test('tools/list 含 8 个工具（含 boss_filter）', async () => {
  const r = await handleMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, {});
  assert.equal(r.result.tools.length, TOOLS.length);
  assert.equal(TOOLS.length, 8);
  assert.ok(r.result.tools.some((t) => t.name === 'boss_filter'));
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

test('boss_filter 与 boss_export 支持基于 input 文件路径串联（省 Token）', async () => {
  const home = mkdtempSync(join(tmpdir(), 'bj-mcp-'));
  const env = { BOSS_JOB_HOME: home };
  const searchFile = join(home, 'search.json');
  writeFileSync(
    searchFile,
    JSON.stringify([
      { id: 'ok1', title: '产品经理', salaryRaw: '15-20K', city: '杭州', company: '好公司', url: 'https://www.zhipin.com/job_detail/ok1.html' },
      { id: 'no1', title: '产品经理', salaryRaw: '6-8K', city: '杭州', company: '低薪公司', url: 'https://www.zhipin.com/job_detail/no1.html' },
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
          evaluation: { ok1: { fit: 5, reachability: 4, growth: 4, risk: 1, score: 4.5, reason: '匹配度高' } },
        },
      },
    },
    { env, prefs: { load: () => ({ cities: [{ name: '杭州' }], salary: { floor: 10000 } }) } },
  );
  const exported = JSON.parse(exportRes.result.content[0].text);
  assert.equal(exported.count, 1);
  assert.equal(exported.rejectedCount, 1);
  const md = readFileSync(exported.report, 'utf8');
  assert.match(md, /4\.5 · 匹配度高/);
  assert.match(md, /低薪公司/);
});
