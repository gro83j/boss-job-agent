# boss-job-agent

[![CI](https://github.com/gro83j/boss-job-agent/actions/workflows/ci.yml/badge.svg)]([https://github.com/gro83j/boss-job-agent/actions/workflows/ci.yml](https://github.com/gro83j/boss-job-agent/actions/workflows/ci.yml))
[![npm](https://img.shields.io/npm/v/dsh-boss-job.svg)](https://www.npmjs.com/package/dsh-boss-job)
[![license](https://img.shields.io/npm/l/dsh-boss-job.svg)](LICENSE)
[![M8ven Live](https://m8ven.ai/badge/mcp/gro83j-dsh-boss-job-k7gna2)](https://m8ven.ai/mcp/gro83j/dsh-boss-job)

> [English README](README.en.md) · npm 包与 DSH 插件名保留为 `dsh-boss-job`（无缝兼容已安装用户与 DSH 插件市场）

面向中国求职者的 Boss 直聘全流程开源 AI Agent——原生支持 **Claude Code / Cursor / Codex / DSH**，也可独立作为 CLI 使用：

- **求职迷茫先摸底**：内置中国职场常识与避坑知识库，先做 4 类人群处境诊断与渠道校验，再直接抓 Boss 实时岗位出《真实行情对比表》（薪资中位数、经验学历门槛、HR 活跃占比、外包/销售风险信号）。
- **筛岗 + 简历对齐 + 交互式网页报告**：偏好访谈 + 本地 `resume.md` / `qa.json` → 真实 Chrome/Edge 每日增量采集 → 硬筛 + 简历感知打分 + 定制开场白 → 输出双击可打开的单文件 `report.html`。
- **可控自动打招呼 + AI 辅助跟 HR 沟通（默认预演，显式开启）**：支持按评分阈值或确认清单批量打招呼，以及读取 Boss 聊天收件箱由 AI 辅助回复；内置**每日上限、8–15 秒随机长间隔、防重复投递、验证码熔断，以及面试/谈薪/隐私强制人工接管**。

> 🎥 *Demo GIF 即将补充（展示：对话定偏好/行情摸底 → 真实浏览器采集 → 交互式 HTML 报告 → 受控批量打招呼与 HR 回复分流）*

```text
你的 AI 宿主（Claude Code / Cursor / Codex / DSH）
        │  按 SKILL.md 走处境诊断 / 访谈 / 简历打分 / 投递确认 / HR 回复草拟
        │  通过 MCP（16 个工具，文件串联省 Token）或 CLI 调度
        ▼
  boss-job-agent（Node ≥ 20，零运行时依赖，npm: dsh-boss-job）
        ├─ 拉起独立 Chrome / Edge Profile（绝不碰日常浏览器）
        ├─ CDP 复用真实登录态 → 同源接口拿明文薪资与收件箱列表
        ├─ 本地 resume.md / qa.json / tracker.json / safety.json
        └─ 安全闸门：预演确认 + 每日配额 + 随机长间隔 + 敏感议题人工接管熔断
```

## 核心特性

- **多宿主开箱即用**：一套零依赖核心，同时提供 **Skill**、**MCP Server（16 个工具）** 和 **CLI**，支持 Claude Code、Cursor、Codex、DSH 与任意 MCP 客户端。
- **零第三方依赖 & Chrome/Edge 通吃**：纯 Node.js ESM（≥ 20），不装 Playwright / Puppeteer，不依赖额外大模型 API Key。
- **中国特色求职诊断 + 行情统计**：内置城市产业带对照、国央企/考公渠道分流、招聘黑话避坑表，配合 `market` / `marketSummary` 用实时数据帮用户拍板。
- **简历感知打分 + 单文件交互式 HTML 报告**：离线打开 `report.html` 即可筛选、排序、展开 JD、一键复制定制开场白并标记「已投/忽略」；支持 `--only-new` 每日增量去重。
- **安全可控的自动打招呼（`apply` / `boss_apply_*`）**：默认只读预演，传 `--confirm` / `confirm: true` 才执行；自动跳过本地已投和页面显示「继续沟通」的岗位，默认每日上限 30（硬顶 50）、每条间隔 8–15 秒、遇安全验证或平台上限立刻熔断。
- **带“人工接管闸门”的 AI 陪聊（`chat` / `boss_chat_*`）**：读取收件箱后自动把 HR 消息分成「常规寒暄 / 索要简历 / 需人工接管」三类；**凡涉及约面试、谈薪资、要微信/电话、确认单休外包或不合适，代码层自动拦截发消息，绝不替你乱拍板**。

## 快速安装

环境要求：**Node.js ≥ 20** + 本机 **Google Chrome** 或 **Microsoft Edge**。

### 1. Claude Code（推荐）

```bash
npx dsh-boss-job setup --host claude
claude mcp add boss-job -- npx -y dsh-boss-job mcp
```

### 2. Cursor / Codex

```bash
npx dsh-boss-job setup --host cursor   # 或 --host codex
```

将打印出的 MCP JSON 加入宿主配置：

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
npx dsh-boss-job doctor
npx dsh-boss-job login
npx dsh-boss-job resume import --file resume.md
npx dsh-boss-job search --queries "产品经理,AI产品" --cities "杭州,上海" --only-new
npx dsh-boss-job market --input <search.json>
npx dsh-boss-job filter --input <search.json>
npx dsh-boss-job detail --input <filtered.json> --limit 15
npx dsh-boss-job export --input <details.json> --evaluation <eval.json>
npx dsh-boss-job apply --input <report.json> --limit 10           # 只读预演
npx dsh-boss-job apply --input <report.json> --limit 10 --confirm # 确认后执行打招呼
npx dsh-boss-job chat inbox --unread-only                         # 查看未读 HR 与分流提醒
npx dsh-boss-job safety                                           # 查看/调整今日安全配额
```

## CLI 命令一览

| 命令 | 作用 |
| --- | --- |
| `doctor` | 自检 Node、Chrome/Edge、端口、数据目录与登录态 |
| `login [--timeout 5] [--chrome <path>]` | 启动专用浏览器并等待登录（校验 `wt2` cookie 与页面登录态） |
| `resume [show\|import --file <path>]` | 查看或导入本地简历（`resume.md`）与问答底稿（`qa.json`） |
| `search --queries "A,B" --cities "城A,城B" [--only-new]` | 多城市 × 多关键词搜索，支持每日增量去重 |
| `market --input <search.json> [--json]` | 离线统计各方向薪资中位数、经验/学历门槛、在线占比与风险信号 |
| `filter --input <jobs.json> [--json]` | 按 `preferences.json` 做确定性硬筛 |
| `detail --input <filtered.json> [--limit 15]` | 批量抓 JD 详情（2.5–4.5s 限速，遇风控自动熔断） |
| `export --input <details.json> [--evaluation <eval.json>]` | 同时输出 `report.md`、`report.html` 与 `report.json` |
| `track [--list] [--status applied --ids a,b] [--import <file>]` | 管理本地岗位追踪状态 |
| `apply --input <report.json> [--limit 10] [--confirm]` | 默认预演待投清单；加 `--confirm` 执行可控打招呼投递 |
| `chat <inbox\|read\|reply>` | 读取 Boss 收件箱与消息记录，或发送受人工接管保护的回复 |
| `safety [--max-greets 30] [--max-replies 40]` | 查看或调整每日安全配额与最低投递分 |
| `setup [--host claude\|cursor\|codex\|dsh\|auto]` | 安装 Skill 并输出 MCP 接入配置 |
| `mcp` | 以 MCP stdio server 运行 |

## MCP 工具（16 个）

- **环境与登录**：`boss_doctor` · `boss_login`
- **偏好与简历**：`boss_prefs_get` · `boss_prefs_set` · `boss_resume_get` · `boss_resume_set`
- **采集与筛选**：`boss_search` · `boss_filter` · `boss_detail`
- **追踪与报告**：`boss_track` · `boss_export`
- **可控投递**：`boss_apply_plan` · `boss_apply_run`
- **HR 沟通辅助**：`boss_chat_inbox` · `boss_chat_thread` · `boss_chat_reply`

## 数据隐私、风控边界与免责声明

- **纯本地运行**：所有数据（简历、问答底稿、追踪记录、聊天日志、报告、浏览器 Profile）仅保存在 `~/.dsh-boss-job/`（可通过 `BOSS_JOB_HOME` 覆盖），不上传云端、无遥测。
- **默认安全只读，写操作显式可控**：打招呼与发消息默认只做预演，必须由使用者显式确认执行，并强制受每日配额、随机长间隔、验证码熔断与敏感议题人工接管约束。
- **合规提醒**：本项目仅供个人求职辅助使用，请遵守 Boss 直聘用户协议，合理控制频率；因高频或违规自动化操作产生的账号风控风险由使用者自行承担。

## 开发与贡献

```bash
npm test                 # node:test 零依赖单元测试
node src/cli.mjs --help
```

本项目由个人开发者 **大肥鱼 (gro83j)** 维护，欢迎提交 Issue / PR 或通过邮箱交流：**805947599@qq.com**。

## License & 致谢

- [MIT License](LICENSE)
- 入口分流方法论参考了 MIT 许可的 [career-coach](https://github.com/Jeff-Kazzee/career-coach)。
