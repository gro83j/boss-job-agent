# Phase 4：评分与报告

目标：给用户一份能直接照着投的清单，而不是一堆链接。

## 步骤

1. 逐条读 `boss_detail` 返回的 JD（不是只看标题）：职责、硬性要求、工具、类目、工作制。
2. 按 phase2 的 5 分制 rubric 打 4 个分（1–5），算 `score`（保留一位小数），写一句 `reason`（≤ 40 字）。
3. 生成报告：
   - MCP：`boss_export({ input: "<details.json 或 filtered.json 路径>", evaluation: { [jobId]: { fit, reachability, growth, risk, score, reason } } })`
   - CLI：`dsh-boss-job export --input <details.json> --evaluation <eval.json>`
4. 给用户展示精华总结：
   - 一句话结论（这一轮值不值得投）；
   - 主投 3–5 个（score ≥ 3.5）：岗位/公司/薪资/为什么合适/投递前要补的一句话；
   - 备选 2–4 个：差在哪；
   - 剔除摘要：按原因分组（薪资、年限、排除词、活跃度……）；
   - 风险提示：信息不全、疑似外包、单休、薪资跨度异常。
5. 结尾问用户：要不要针对某个主投岗位准备打招呼话术或修改简历。

## 质量要求

- 主投岗位必须至少读过 JD 正文，不能只凭标题。
- 薪资写页面原文，不要换算；「7-10K·13薪」照抄。
- 不夸大匹配度：岗位年限要求高于用户自述经验时，要明说够不着。
- 不推荐命中用户排除项的岗位（以 `preferences.json` 为准）。
