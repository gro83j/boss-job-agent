# Phase 3：采集与增量去重

目标：在限速与止损前提下拿到列表、硬筛结果与 JD 正文；连续多天找工作时自动跳过看过的老岗位。

## 标准串联顺序（MCP 优先，全程用 `file` 串联省 Token）

1. **列表搜索（支持每日增量去重）**：
   - 首次采集：`boss_search({ queries: [...], cities: [...], pages: 1 })`
   - 次日/日常增量刷新：`boss_search({ queries: [...], cities: [...], pages: 1, onlyNew: true })` → 自动跳过 `~/.dsh-boss-job/tracker.json` 里已记录过的岗位，并在返回里标明 `freshCount` 和 `skippedSeenCount`。
   - CLI 等价命令：`dsh-boss-job search --queries "词A,词B" --cities "城市A,城市B" --pages 1 --only-new`
2. **硬筛**：
   - MCP：`boss_filter({ input: "<search 返回的 file>" })` → 返回 `file`（`filtered.json`）与保留/剔除摘要。
   - CLI：`dsh-boss-job filter --input <search.json>`
3. **抓详情**：
   - MCP：`boss_detail({ input: "<filtered 返回的 file>", limit: 15 })` → 返回 `file`（`details.json`）与截断版 JD（磁盘保留全文）。
   - CLI：`dsh-boss-job detail --input <filtered.json> --limit 15`
4. **分批播报**：多批之间向用户报进度（已看 N 个、剩 M 个、有无异常）；单轮总详情 ≤ 60。

## 止损

- 页面出现 `安全验证`、`_security_check`、验证码 → 立即停，保留已抓数据并告诉用户。
- 连续 3 个详情未加载出 JD 或被重定向 → 视为风控，停止本轮。
- 登录态失效（无 `wt2` 或页面出现登录按钮）→ 停，让用户重新 `login`。

## 注意

- 列表搜索优先走站点同源接口拿明文薪资；若接口触发风控（code 37）自动回退 DOM 解析，以详情页 `.salary` 明文为准。
- 详情页可能带登录弹窗，但正文仍可读；不要点弹窗里的按钮。
- 始终复用同一个 tab，不要并发开多个 tab。
