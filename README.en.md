# boss-job-agent

[![CI](https://github.com/gro83j/boss-job-agent/actions/workflows/ci.yml/badge.svg)]([https://github.com/gro83j/boss-job-agent/actions/workflows/ci.yml](https://github.com/gro83j/boss-job-agent/actions/workflows/ci.yml))
[![npm](https://img.shields.io/npm/v/dsh-boss-job.svg)](https://www.npmjs.com/package/dsh-boss-job)
[![license](https://img.shields.io/npm/l/dsh-boss-job.svg)](LICENSE)
[![M8ven Live](https://m8ven.ai/badge/mcp/gro83j-dsh-boss-job-k7gna2)](https://m8ven.ai/mcp/gro83j/dsh-boss-job)

> [中文文档](README.md) · The npm package & DSH bundle identifier remains `dsh-boss-job` for seamless backwards compatibility.

An open-source AI job-screening and market-probing agent for **Boss直聘 (Boss Zhipin)** — works out of the box with **Claude Code, Cursor, Codex, DSH**, or standalone via CLI:
- **Already have a target role**: preference interview → real Chrome/Edge collection → hard filtering & AI JD scoring → ranked shortlist report;
- **Still exploring directions**: built-in China job-market knowledge base (city industry clusters, hiring channel fit, red-flag patterns) + live Boss Zhipin market probing with deterministic stats (`marketSummary`) so you decide with real market data instead of guesswork.

> 🎥 *Demo GIF coming soon (preference interview / market probe → real browser collection → hard filter & AI scoring → actionable shortlist)*

```text
Your AI Host (Claude Code / Cursor / Codex / DSH)
        │  China market diagnosis / preference interview / scoring via SKILL.md
        │  8 MCP tools (file-backed for low token usage) or CLI
        ▼
  boss-job-agent (Node ≥ 20, zero runtime deps, npm: dsh-boss-job)
        ├─ Launches an isolated Chrome / Edge profile (never touches your daily browser)
        ├─ Reuses your real session over CDP → plaintext salaries via same-origin API
        └─ Deterministic market stats → rate-limited JD fetch → filtering & report
```

## Highlights

- **Multi-host ready**: One zero-dependency core exposing **Skill**, **MCP Server (8 tools)**, and **CLI** for Claude Code, Cursor, Codex, DSH, and any MCP client.
- **Market-backed career diagnosis (China context)**: 4-persona triage (students/grads, 1–3 yr switchers, 3+ yr / career gap, cross-city movers), city industry-cluster checks, hiring-channel guidance, and deterministic `marketSummary` (salary medians, experience/degree barriers, recruiter online ratio, outsourcing/sales red-flag counts).
- **Zero runtime dependencies**: Pure Node.js ESM (≥ 20). No Playwright, no Puppeteer, no extra LLM API key required.
- **Real browser, plaintext salaries**: Uses your own logged-in Chrome or Microsoft Edge profile over native WebSocket CDP to call Boss Zhipin's same-origin endpoint, bypassing PUA font obfuscation cleanly.
- **Token-efficient MCP pipeline**: `boss_search` → `boss_filter` → `boss_detail` → `boss_export` persist full payloads locally and pass file paths between steps instead of flooding the model context.
- **Zero hardcoded bias & safe read-only (current release)**: No preset city, industry, or salary defaults; 2.5–4.5s randomized intervals, ≤ 60 JDs per round, immediate circuit-breaker on CAPTCHA or repeated errors.

## Quick Start

Requires **Node.js ≥ 20** and **Google Chrome** or **Microsoft Edge**.

### 1. Claude Code (recommended)

```bash
npx dsh-boss-job setup --host claude
claude mcp add boss-job -- npx -y dsh-boss-job mcp
```

### 2. Cursor / Codex

```bash
npx dsh-boss-job setup --host cursor   # or --host codex
```

Add the printed snippet to your host MCP config:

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

### 3. DSH (DeepSeek Harness)

```bash
dsh plugin --profile desktop add dsh-boss-job
```

### 4. Standalone CLI

```bash
npx dsh-boss-job doctor
npx dsh-boss-job login
npx dsh-boss-job search --queries "Product Manager,AI PM" --cities "Hangzhou,Shanghai" --pages 1
npx dsh-boss-job market --input <search.json>
npx dsh-boss-job filter --input <search.json>
npx dsh-boss-job detail --input <filtered.json> --limit 15
npx dsh-boss-job export --input <details.json> --evaluation <eval.json>
```

## CLI Reference

| Command | Description |
| --- | --- |
| `doctor` | Check Node, Chrome/Edge, port, data directory, and login state |
| `login [--timeout 5] [--chrome <path>]` | Launch dedicated browser and wait for `wt2` session cookie |
| `search --queries "A,B" --cities "C1,C2" [--pages 1] [--json]` | Multi-city × multi-query search, persisted to JSON |
| `market --input <search.json> [--json]` | Offline market stats (salary median, experience/degree distribution, risk signals) |
| `filter --input <jobs.json> [--out <dir>] [--json]` | Deterministic filtering against `preferences.json` |
| `detail --input <filtered.json> [--limit 15] [--json]` | Rate-limited JD fetcher (`--input`, `--ids`, or `--file`) |
| `export --input <details.json> [--evaluation <eval.json>] [--out <dir>]` | Export Markdown + JSON screening report |
| `setup [--host claude\|cursor\|codex\|dsh\|auto]` | Install Skill and print MCP setup instructions |
| `mcp` | Start the stdio MCP server |

## MCP Tools (8)

`boss_doctor` · `boss_login` · `boss_search` (includes `marketSummary`) · `boss_filter` · `boss_detail` · `boss_prefs_get` · `boss_prefs_set` · `boss_export`

## Privacy & Compliance

- All runtime data stays locally under `~/.dsh-boss-job/` (override via `BOSS_JOB_HOME`). No cloud upload, no telemetry.
- Uses an isolated browser profile; never touches your daily Chrome/Edge profile.
- For personal job-search assistance only. Please respect Boss Zhipin's Terms of Service.

## FAQ

- **Chrome not found?** Automatically falls back to Microsoft Edge. You can also set `CHROME_PATH` or pass `--chrome <path>`.
- **Port conflict?** Windows reserved range 9201–9300 is skipped automatically; set `BOSS_JOB_PORT` (1024–65535) to pin a custom port.

## Roadmap

- [x] **v0.6.0**: Chrome & Edge support, CLI/MCP parity fixes, new `boss_filter` tool, file-backed low-token MCP pipeline
- [x] **v0.6.5**: Enhanced China job-market career diagnosis + `market` stats engine backed by live Boss Zhipin data
- [ ] **v0.7.0**: Resume-aware scoring, tailored greeting drafts, zero-dependency interactive HTML report, daily incremental deduplication
- [ ] **v0.8.0**: Safeguarded auto-greeting & AI-assisted recruiter chat (daily caps, randomized delays, human handoff for interviews/salary, CAPTCHA circuit breaker)

## Development

```bash
npm test
node src/cli.mjs --help
```

Maintained by **gro83j** — Issues, PRs, and feedback are welcome (`805947599@qq.com`).

## License & Acknowledgements

- [MIT License](LICENSE)
- Phase 0.5 career-discovery structure inspired by [career-coach](https://github.com/Jeff-Kazzee/career-coach) (MIT).
