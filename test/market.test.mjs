import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatMarketSummary, summarizeGroup, summarizeMarket } from '../src/core/market.mjs';

const sampleJobs = [
  {
    id: '1',
    title: '产品经理',
    salaryRaw: '15-20K',
    city: '杭州',
    searchCity: '杭州',
    searchQuery: '产品经理',
    exp: '3-5年',
    degree: '本科',
    company: '甲公司',
    bossOnline: true,
    tags: ['B端', '双休'],
  },
  {
    id: '2',
    title: 'AI产品经理',
    salaryRaw: '12-18K·14薪',
    city: '杭州',
    searchCity: '杭州',
    searchQuery: '产品经理',
    exp: '1-3年',
    degree: '本科',
    company: '乙公司',
    activeText: '3日内活跃',
    tags: ['大模型'],
  },
  {
    id: '3',
    title: '驻场产品经理（外包）',
    salaryRaw: '8-20K',
    city: '杭州',
    searchCity: '杭州',
    searchQuery: '产品经理',
    exp: '1-3年',
    degree: '大专',
    company: '丙人力外包',
    activeText: '本月活跃',
    tags: ['外包', '大小周'],
  },
  {
    id: '4',
    title: '管培生（电话销售）',
    salaryRaw: '6-15K',
    city: '成都',
    searchCity: '成都',
    searchQuery: '运营',
    exp: '经验不限',
    degree: '大专',
    company: '丁公司',
    activeText: '今日活跃',
    tags: ['无责底薪', '高提成'],
  },
];

test('summarizeGroup 正确计算薪资中位数、活跃占比与风险信号', () => {
  const g = summarizeGroup(sampleJobs.slice(0, 3));
  assert.equal(g.count, 3);
  assert.equal(g.salary.knownCount, 3);
  assert.equal(g.salary.minMedian, 12000);
  assert.equal(g.salary.maxMedian, 20000);
  assert.equal(g.salary.medianRange, '12K-20K');
  assert.equal(g.recruiter.onlineCount, 1);
  assert.equal(g.recruiter.recent3dCount, 2);
  assert.equal(g.signals.outsourcing, 1);
  assert.equal(g.signals.scheduleRisk, 1);
  assert.equal(g.signals.wideSalarySpread, 1);
  assert.equal(g.expDistribution['1-3年'], 2);
});

test('summarizeMarket 按城市×方向分组并生成可读 Markdown 表格', () => {
  const summary = summarizeMarket(sampleJobs);
  assert.equal(summary.total, 4);
  assert.equal(summary.groupCount, 2);
  const chengdu = summary.groups.find((g) => g.city === '成都');
  assert.equal(chengdu.signals.trainee, 1);
  assert.equal(chengdu.signals.salesLike, 1);
  assert.equal(chengdu.signals.commissionHint, 1);
  assert.equal(chengdu.signals.wideSalarySpread, 1);

  const md = formatMarketSummary(summary);
  assert.match(md, /\| 杭州 \| 产品经理 \| 3 \| 12K-20K \|/);
  assert.match(md, /\| 成都 \| 运营 \| 1 \| 6K-15K \|/);
  assert.match(md, /外包\/派遣 1/);
  assert.match(md, /销售类 1/);
});

test('summarizeMarket 空数组安全返回', () => {
  const summary = summarizeMarket([]);
  assert.equal(summary.total, 0);
  assert.match(formatMarketSummary(summary), /暂无可统计/);
});
