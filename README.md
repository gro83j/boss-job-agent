# boss-job-agent

[![CI](https://github.com/gro83j/boss-job-agent/actions/workflows/ci.yml/badge.svg)]([https://github.com/gro83j/boss-job-agent/actions/workflows/ci.yml](https://github.com/gro83j/boss-job-agent/actions/workflows/ci.yml))
[![npm](https://img.shields.io/npm/v/dsh-boss-job.svg)](https://www.npmjs.com/package/dsh-boss-job)
[![license](https://img.shields.io/npm/l/dsh-boss-job.svg)](LICENSE)
[![M8ven Live](https://m8ven.ai/badge/mcp/gro83j-dsh-boss-job-k7gna2)](https://m8ven.ai/mcp/gro83j/dsh-boss-job)

> [English README](README.en.md) · npm 包与 DSH 插件名保留为 `dsh-boss-job`（无缝兼容已安装用户与 DSH 插件市场）

面向中国求职者的 Boss 直聘开源 AI Agent 工具——原生支持 **Claude Code / Cursor / Codex / DSH**，也可独立作为 CLI 使用：
- **已经有目标岗位**：多轮访谈定偏好 → 真实 Chrome/Edge 采集 → 硬筛 + 读 JD 打分 → 输出主投/备选/剔除清单；
- **对方向还迷茫**：内置中国职场常识与避坑知识库，先做处境诊断与渠道校验，再直接抓 Boss 实时岗位出《真实行情对比表》（薪资中位数、经验学历门槛、HR 活跃占比、外包/销售风险信号），用真实数据帮你拍板，不闭着眼睛瞎算命。

> 🎥 *Demo GIF 即将补充（展示：对话定偏好/行情摸底 → 真实浏览器自动翻页采集 → 硬筛打分 → 导出可投递报告）*

```text
你的 AI 宿主（Claude Code / Cursor / Codex / DSH）
        │  按 SKILL.md 走处境诊断 / 偏好访谈 / 打分与总结
        │  通过 MCP（8 个工具，文件串联省 Token）或 CLI 调度
        ▼
  boss-job-agent（Node ≥ 20，零运行时依赖，npm: dsh-boss-job）
        ├─ 拉起独立 Chrome / Edge Profile（绝不碰日常浏览器）
        ├─ CDP 复用真实登录态 → 同源接口拿明文薪资（绕开 PUA 字体乱码）
        └─ 确定性行情统计（market）→ 限速读 JD → 本地硬筛 → 输出筛选报告
```

## 核心特性

- **多宿主开箱即用**：一套零依赖核心，同时提供 **Skill**（AI 工作流 + 中国职场知识库）、**MCP Server**（8 个工具）和 **CLI**，支持 Claude Code、Cursor、Codex、DSH 与任意 MCP 客户端。
- **数据驱动的方向诊断（中国特色）**：内置 4 类求职人群分流（应届生 / 1–3 年新人 / 3 年+空窗再就业 / 跨城返乡）、城市产业带对照、体制内/国企渠道分流和常见招聘黑话避坑表；结合 `boss_search` 返回的确定性 `marketSummary` 对比备选方向真实行情。
- **零第三方依赖**：纯 Node.js ESM（≥ 20），不装 Playwright / Puppeteer，不依赖任何大模型 API Key（推理全部由你的宿主 AI 完成）。
- **真实浏览器 + 明文薪资**：复用你本机 Chrome 或 Microsoft Edge 的独立 Profile 扫码登录，走站点同源接口直接拿明文薪资，告别字体混淆乱码与指纹对抗。
- **Token 友好**：MCP 工具全部支持本地 JSON 落盘 + `file` 路径串联（`boss_search` → `boss_filter` → `boss_detail` → `boss_export`），避免大段 JD 撑爆上下文。
- **零预设偏见 & 克制只读（当前版本）**：代码里不写死任何默认城市、行业或薪资门槛；限速 2.5–4.5 秒、单轮详情 ≤ 60、遇风控立刻熔断停止；当前版本严格只读，不自动发消息。

## 快速安装

环境要求：**Node.js ≥ 20** + 本机 **Google Chrome** 或 **Microsoft Edge**。

### 1. Claude Code（推荐，一行接入）

```bash
# 安装 Skill（工作流提示词 + 中国职场知识库）
npx dsh-boss-job setup --host claude

# 一行注册 MCP Server
claude mcp add boss-job -- npx -y dsh-boss-job mcp
```

### 2. Cursor / Codex

```bash
# 安装 Skill 并打印对应的 MCP JSON 配置
npx dsh-boss-job setup --host cursor   # 或 --host codex
```

将打印出的 JSON 加入宿主 MCP 配置：

```json
{
  "mcpServers": {
    "boss-job": {
      "command": "npx",
      "args": ["-y", "dsh-boss-job", "mcp"]
    }
  }
}
```

### 3. DSH（DeepSeek Harness）插件市场一键安装

```bash
dsh plugin --profile desktop add dsh-boss-job
```

### 4. 直接作为 CLI 使用

```bash
npx dsh-boss-job doctor      # 自检 Node、Chrome/Edge、端口与登录态
npx dsh-boss-job login       # 弹出专用浏览器窗口，扫码或验证码登录
npx dsh-boss-job search --queries "产品经理,AI产品" --cities "杭州,上海" --pages 1
npx dsh-boss-job market --input <search.json>
npx dsh-boss-job filter --input <search.json>
npx dsh-boss-job detail --input <filtered.json> --limit 15
npx dsh-boss-job export --input <details.json> --evaluation <eval.json>
```

装好 Skill + MCP 并完成一次 `login` 后，你可以直接在 AI 对话里说：

- 已有方向：*“帮我筛 Boss 直聘岗位，我想做产品经理，杭州或上海，15K 以上，不要外包。”*
- 还在迷茫：*“我明年本科毕业 / 工作两年想转行，现在很迷茫不知道投什么，帮我看看成都和杭州的真实行情。”*

## 为什么不用 Playwright？

Boss 直聘的风控覆盖 TLS 指纹、`__zp_stoken__`、PUA 字体混淆和多层验证码。模拟浏览器方案维护成本极高，而**复用真实 Chrome/Edge + 真实登录态**是最稳定的长期解法：

1. 启动独立 Profile（`~/.dsh-boss-job/chrome-profile`），与你日常浏览器完全隔离；
2. 通过原生 WebSocket CDP 在页面上下文调用同源 joblist 接口，直接拿到明文薪资；
3. 详情页按 2.5–4.5s 随机间隔抓取 JD、公司规模与招聘者活跃状态，遇验证码立即停止。

## CLI 命令一览

| 命令 | 作用 |
| --- | --- |
| `doctor` | 自检 Node、Chrome/Edge、端口、数据目录与登录态 |
| `login [--timeout 5] [--chrome <path>]` | 启动专用浏览器并等待登录（校验 `wt2` cookie 与页面登录态） |
| `search --queries "A,B" --cities "城A,城B" [--pages 1] [--json]` | 多城市 × 多关键词搜索并落盘 |
| `market --input <search.json> [--json]` | 离线统计各方向薪资中位数、经验/学历门槛、在线占比与风险信号 |
| `filter --input <jobs.json> [--out <dir>] [--json]` | 按 `preferences.json` 做确定性硬筛，输出保留与剔除原因 |
| `detail --input <filtered.json> [--limit 15] [--json]` | 批量抓 JD 详情（支持 `--input` / `--ids` / `--file`，遇风控自动熔断） |
| `export --input <details.json> [--evaluation <eval.json>] [--out <dir>]` | 渲染主投/备选/剔除 Markdown 报告与 JSON |
| `setup [--host claude\|cursor\|codex\|dsh\|auto]` | 安装 Skill 并输出 MCP 接入命令/配置 |
| `mcp` | 以 MCP stdio server 运行 |

## MCP 工具（8 个）

`boss_doctor` · `boss_login` · `boss_search`（自带 `marketSummary`）· `boss_filter` · `boss_detail` · `boss_prefs_get` · `boss_prefs_set` · `boss_export`

## 数据隐私与合规边界

- **纯本地运行**：所有数据仅保存在 `~/.dsh-boss-job/`（可通过 `BOSS_JOB_HOME` 覆盖），不上传云端、无遥测、无 API Key。
- **浏览器隔离**：专用 Profile 与你的日常 Chrome/Edge 完全隔离。
- **合规声明**：本项目仅供个人求职辅助使用，请遵守 Boss 直聘用户协议，切勿用于高频、批量或商业采集。

## 常见问题

- **找不到 Chrome？** 已自动支持 Microsoft Edge 回退；也可通过环境变量 `CHROME_PATH` 或 `--chrome <path>` 指定任意 Chromium 内核浏览器路径。
- **端口被占用？** Windows 保留端口段 9201–9300 会自动跳过；如需指定固定端口，设置环境变量 `BOSS_JOB_PORT`（1024–65535）。
- **提示未登录？** 请确认是在本工具弹出的专用窗口里扫码登录，而不是日常浏览器；重新执行一次 `login` 即可。

## Roadmap

- [x] **v0.6.0**：兼容 Chrome & Edge、修复 CLI/MCP 参数错位、新增 `boss_filter`、MCP 全链路文件串联省 Token
- [x] **v0.6.5**：中国特色求职方向诊断（4 类人群分流 + 中国职场避坑知识库 + `market` 实时行情统计对比）
- [ ] **v0.7.0**：简历感知打分 + 定制打招呼话术草稿 + 零依赖单文件交互式 HTML 报告 + 每日增量去重
- [ ] **v0.8.0**：可控的半自动/全自动打招呼投递与 AI 辅助 HR 沟通（内置每日上限、随机长间隔、敏感议题人工接管与风控熔断）

## 开发与贡献

```bash
npm test                 # node:test 零依赖单元测试
node src/cli.mjs --help
```

本项目由个人开发者 **大肥鱼 (gro83j)** 维护，欢迎提交 Issue / PR 或通过邮箱交流：**805947599@qq.com**。

## License & 致谢

- [MIT License](LICENSE)
- 入口分流方法论参考了 MIT 许可的 [career-coach](https://github.com/Jeff-Kazzee/career-coach)。
