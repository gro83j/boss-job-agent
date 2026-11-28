# boss-job-agent

[![CI](https://github.com/gro83j/boss-job-agent/actions/workflows/ci.yml/badge.svg)]([https://github.com/gro83j/boss-job-agent/actions/workflows/ci.yml](https://github.com/gro83j/boss-job-agent/actions/workflows/ci.yml))
[![npm](https://img.shields.io/npm/v/dsh-boss-job.svg)](https://www.npmjs.com/package/dsh-boss-job)
[![license](https://img.shields.io/npm/l/dsh-boss-job.svg)](LICENSE)
[![M8ven Live](https://m8ven.ai/badge/mcp/gro83j-dsh-boss-job-k7gna2)](https://m8ven.ai/mcp/gro83j/dsh-boss-job)

> [English README](README.en.md) · npm 包与 DSH 插件名保留为 `dsh-boss-job`（无缝兼容已安装用户与 DSH 插件市场）

面向中国求职者的 Boss 直聘开源 AI Agent 工具——原生支持 **Claude Code / Cursor / Codex / DSH**，也可独立作为 CLI 使用：
- **已有目标岗位**：偏好访谈 + 本地简历对齐 → 真实 Chrome/Edge 增量采集 → 硬筛 + 简历感知打分 + 自动写好定制开场白 → 输出**单文件交互式 HTML 报告**（筛选、排序、一键复制话术、标记已投）；
- **对方向还迷茫**：内置中国职场常识与避坑知识库，先做处境诊断与渠道校验，再直接抓 Boss 实时岗位出《真实行情对比表》（薪资中位数、经验学历门槛、HR 活跃占比、外包/销售风险信号），用真实数据帮你拍板。

> 🎥 *Demo GIF 即将补充（展示：对话定偏好/载入简历 → 真实浏览器自动翻页采集 → 硬筛打分 → 打开交互式 HTML 报告一键复制开场白）*

```text
你的 AI 宿主（Claude Code / Cursor / Codex / DSH）
        │  按 SKILL.md 走处境诊断 / 偏好访谈 / 简历打分与写开场白
        │  通过 MCP（11 个工具，文件串联省 Token）或 CLI 调度
        ▼
  boss-job-agent（Node ≥ 20，零运行时依赖，npm: dsh-boss-job）
        ├─ 拉起独立 Chrome / Edge Profile（绝不碰日常浏览器）
        ├─ CDP 复用真实登录态 → 同源接口拿明文薪资（绕开 PUA 字体乱码）
        ├─ 本地 resume.md / qa.json / tracker.json（每日增量去重 + 状态追踪）
        └─ 离线行情统计（market）→ 限速读 JD → 输出 report.html + report.md
```

## 核心特性

- **多宿主开箱即用**：一套零依赖核心，同时提供 **Skill**（AI 工作流 + 中国职场知识库）、**MCP Server（11 个工具）** 和 **CLI**，支持 Claude Code、Cursor、Codex、DSH 与任意 MCP 客户端。
- **简历感知打分 + 定制打招呼话术**：把本地简历（`resume.md`）与问答底稿（`qa.json`）留在自己硬盘上，AI 对照 JD 标出简历待补短板，并为每个主投岗位写好不吹牛、贴合 JD 的定制开场白。
- **零依赖单文件交互式 HTML 报告**：双击 `report.html` 离线即可打开，支持按主投/备选/剔除切换、关键词搜索、按评分/薪资/活跃度排序、展开完整 JD、**一键复制打招呼话术**、本地勾选「已投/忽略」并导出 JSON 同步回追踪库。
- **每日增量去重（`--only-new` / `onlyNew`）**：自动记录看过的岗位到 `tracker.json`，每天刷新只看新发布的职位，不错过也不重复看。
- **数据驱动的方向诊断（中国特色）**：内置 4 类求职人群分流、城市产业带对照、体制内/国企渠道分流与常见招聘黑话避坑表，结合 `marketSummary` 实测对比各方向真实行情。
- **零第三方依赖 & 真实浏览器明文薪资**：纯 Node.js ESM（≥ 20），不装 Playwright / Puppeteer，不依赖大模型 API Key；自动兼容 Chrome 与 Microsoft Edge。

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
npx dsh-boss-job doctor                          # 自检 Node、Chrome/Edge、端口与登录态
npx dsh-boss-job login                           # 弹出专用浏览器窗口，扫码或验证码登录
npx dsh-boss-job resume import --file resume.md  # 可选：导入本地简历用于精准打分与话术
npx dsh-boss-job search --queries "产品经理,AI产品" --cities "杭州,上海" --only-new
npx dsh-boss-job market --input <search.json>    # 离线行情统计
npx dsh-boss-job filter --input <search.json>    # 确定性硬筛
npx dsh-boss-job detail --input <filtered.json> --limit 15
npx dsh-boss-job export --input <details.json> --evaluation <eval.json>
npx dsh-boss-job track --status applied --ids <id1,id2>
```

## CLI 命令一览

| 命令 | 作用 |
| --- | --- |
| `doctor` | 自检 Node、Chrome/Edge、端口、数据目录与登录态 |
| `login [--timeout 5] [--chrome <path>]` | 启动专用浏览器并等待登录（校验 `wt2` cookie 与页面登录态） |
| `resume [show\|import --file <path>]` | 查看或导入本地简历（`resume.md`）与问答底稿（`qa.json`） |
| `search --queries "A,B" --cities "城A,城B" [--pages 1] [--only-new]` | 多城市 × 多关键词搜索，支持每日增量去重 |
| `market --input <search.json> [--json]` | 离线统计各方向薪资中位数、经验/学历门槛、在线占比与风险信号 |
| `filter --input <jobs.json> [--out <dir>] [--json]` | 按 `preferences.json` 做确定性硬筛，输出保留与剔除原因 |
| `detail --input <filtered.json> [--limit 15] [--json]` | 批量抓 JD 详情（支持 `--input` / `--ids` / `--file`，遇风控自动熔断） |
| `export --input <details.json> [--evaluation <eval.json>] [--out <dir>]` | 同时渲染 `report.md`、`report.html`（交互面板）与 `report.json` |
| `track [--list] [--status applied --ids a,b] [--import <file.json>]` | 管理本地岗位投递/忽略追踪状态 |
| `setup [--host claude\|cursor\|codex\|dsh\|auto]` | 安装 Skill 并输出 MCP 接入命令/配置 |
| `mcp` | 以 MCP stdio server 运行 |

## MCP 工具（11 个）

`boss_doctor` · `boss_login` · `boss_search` · `boss_filter` · `boss_detail` · `boss_prefs_get` · `boss_prefs_set` · `boss_resume_get` · `boss_resume_set` · `boss_track` · `boss_export`

## 数据隐私与合规边界

- **纯本地运行**：简历、问答底稿、追踪记录、报告和浏览器 profile 全部保存在 `~/.dsh-boss-job/`（可用 `BOSS_JOB_HOME` 覆盖），不上传云端、无遥测、无 API Key。
- **浏览器隔离**：专用 Profile 与你的日常 Chrome/Edge 完全隔离。
- **合规声明**：当前版本严格只读、限速（2.5–4.5s）且遇验证立即熔断；仅供个人求职辅助使用，请遵守 Boss 直聘用户协议。

## Roadmap

- [x] **v0.6.0**：兼容 Chrome & Edge、修复 CLI/MCP 参数错位、新增 `boss_filter`、MCP 全链路文件串联省 Token
- [x] **v0.6.5**：中国特色求职方向诊断（4 类人群分流 + 中国职场避坑知识库 + `market` 实时行情统计对比）
- [x] **v0.7.0**：本地简历/问答底稿管理 + 简历感知打分与定制开场白 + 零依赖单文件交互式 HTML 报告 + 每日增量去重与状态追踪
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
