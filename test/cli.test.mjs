import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dataDir, prefsFile } from '../src/core/paths.mjs';
import { main, parseFlags, readJobs } from '../src/cli.mjs';

test('--version 打印 package.json 版本', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const out = execFileSync(process.execPath, ['src/cli.mjs', '--version'], { encoding: 'utf8' });
  assert.equal(out.trim(), pkg.version);
});

test('--help 列出全部核心命令（含 market/resume/track）', () => {
  const out = execFileSync(process.execPath, ['src/cli.mjs', '--help'], { encoding: 'utf8' });
  for (const cmd of ['login', 'search', 'market', 'resume', 'track', 'detail', 'filter', 'export', 'mcp', 'setup', 'doctor']) {
    assert.match(out, new RegExp(cmd));
  }
});

test('dataDir 优先 BOSS_JOB_HOME', () => {
  assert.equal(dataDir({ BOSS_JOB_HOME: 'C:/tmp/bj' }), 'C:/tmp/bj');
  assert.match(prefsFile({}), /\.dsh-boss-job[\\/]preferences\.json$/);
});

test('parseFlags 支持 --key value、--key=value 与布尔开关', () => {
  assert.deepEqual(
    parseFlags(['--input', 'a.json', '--limit=15', '--only-new']),
    { input: 'a.json', limit: '15', 'only-new': true },
  );
});

test('readJobs 兼容数组、{jobs} 与 filter 产出的 {kept}', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bj-cli-'));
  const f1 = join(dir, 'arr.json');
  const f2 = join(dir, 'kept.json');
  writeFileSync(f1, JSON.stringify([{ id: '1' }]));
  writeFileSync(f2, JSON.stringify({ kept: [{ id: '2' }], rejected: [] }));
  assert.equal(readJobs(f1)[0].id, '1');
  assert.equal(readJobs(f2)[0].id, '2');
});

test('filter 与 export 支持 --input / --evaluation 并输出 report.md 与 report.html', async () => {
  const home = mkdtempSync(join(tmpdir(), 'bj-home-'));
  const env = { BOSS_JOB_HOME: home };
  const jobsFile = join(home, 'jobs.json');
  const evalFile = join(home, 'eval.json');
  const outDir = join(home, 'report-out');
  writeFileSync(
    jobsFile,
    JSON.stringify([
      { id: 'j1', title: '产品经理', company: '示例公司', salary: '15-20K', city: '杭州', url: '[https://www.zhipin.com/job_detail/j1.html](https://www.zhipin.com/job_detail/j1.html)' },
    ]),
  );
  writeFileSync(
    evalFile,
    JSON.stringify({ j1: { fit: 5, reachability: 4, growth: 4, risk: 1, score: 4.5, reason: '高度匹配', greeting: '您好，想沟通此岗位。' } }),
  );

  let filterOut = '';
  const code1 = await main(['filter', '--input', jobsFile, '--json'], {
    env,
    stdout: (s) => { filterOut += s; },
    stderr: () => {},
  });
  assert.equal(code1, 0);
  const filtered = JSON.parse(filterOut);
  assert.equal(filtered.keptCount, 1);

  let exportOut = '';
  const code2 = await main(['export', '--input', filtered.file, '--evaluation', evalFile, '--out', outDir], {
    env,
    stdout: (s) => { exportOut += s; },
    stderr: () => {},
  });
  assert.equal(code2, 0);
  assert.match(exportOut, /report\.md/);
  assert.match(exportOut, /report\.html/);
  assert.ok(existsSync(join(outDir, 'report.html')));
  const md = readFileSync(join(outDir, 'report.md'), 'utf8');
  assert.match(md, /4\.5 · 高度匹配/);
});

test('market 命令支持 Markdown 与 --json 离线统计', async () => {
  const home = mkdtempSync(join(tmpdir(), 'bj-mkt-'));
  const jobsFile = join(home, 'search.json');
  writeFileSync(
    jobsFile,
    JSON.stringify([
      { id: 'j1', title: '产品经理', salaryRaw: '15-20K', searchCity: '杭州', searchQuery: '产品经理', exp: '3-5年', degree: '本科', bossOnline: true },
    ]),
  );

  let mdOut = '';
  assert.equal(
    await main(['market', '--input', jobsFile], { stdout: (s) => { mdOut += s; }, stderr: () => {} }),
    0,
  );
  assert.match(mdOut, /15K-20K/);

  let jsonOut = '';
  assert.equal(
    await main(['market', '--input', jobsFile, '--json'], { stdout: (s) => { jsonOut += s; }, stderr: () => {} }),
    0,
  );
  const parsed = JSON.parse(jsonOut);
  assert.equal(parsed.total, 1);
  assert.equal(parsed.groups[0].salary.minMedian, 15000);
});

test('resume 与 track 命令支持导入简历、标记状态与查询统计', async () => {
  const home = mkdtempSync(join(tmpdir(), 'bj-rt-'));
  const env = { BOSS_JOB_HOME: home };
  const sampleResume = join(home, 'my.md');
  writeFileSync(sampleResume, '# 个人简历\n3 年财务分析经验');

  let out1 = '';
  assert.equal(await main(['resume', 'import', '--file', sampleResume], { env, stdout: (s) => { out1 += s; }, stderr: () => {} }), 0);
  assert.match(out1, /简历已导入本地/);

  let out2 = '';
  assert.equal(await main(['resume', 'show', '--json'], { env, stdout: (s) => { out2 += s; }, stderr: () => {} }), 0);
  assert.equal(JSON.parse(out2).hasResume, true);

  let out3 = '';
  assert.equal(await main(['track', '--status', 'applied', '--ids', 'id1,id2'], { env, stdout: (s) => { out3 += s; }, stderr: () => {} }), 0);
  assert.match(out3, /标记为 applied/);

  let out4 = '';
  assert.equal(await main(['track', '--json'], { env, stdout: (s) => { out4 += s; }, stderr: () => {} }), 0);
  assert.equal(JSON.parse(out4).applied, 2);
});

test('detail 缺少参数时提示 --input 与 --limit 用法', async () => {
  let err = '';
  const code = await main(['detail'], {
    stdout: () => {},
    stderr: (s) => { err += s; },
  });
  assert.equal(code, 1);
  assert.match(err, /--input/);
  assert.match(err, /--limit/);
});
