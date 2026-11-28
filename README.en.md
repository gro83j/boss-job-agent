# boss-job-agent

[![CI](https://github.com/gro83j/boss-job-agent/actions/workflows/ci.yml/badge.svg)]([https://github.com/gro83j/boss-job-agent/actions/workflows/ci.yml](https://github.com/gro83j/boss-job-agent/actions/workflows/ci.yml))
[![npm](https://img.shields.io/npm/v/dsh-boss-job.svg)](https://www.npmjs.com/package/dsh-boss-job)
[![license](https://img.shields.io/npm/l/dsh-boss-job.svg)](LICENSE)
[![M8ven Live](https://m8ven.ai/badge/mcp/gro83j-dsh-boss-job-k7gna2)](https://m8ven.ai/mcp/gro83j/dsh-boss-job)

> [中文文档](README.md) · The npm package & DSH bundle identifier remains `dsh-boss-job` for seamless backwards compatibility.

An open-source AI job-screening, resume-matching, and market-probing agent for **Boss直聘 (Boss Zhipin)** — works out of the box with **Claude Code, Cursor, Codex, DSH**, or standalone via CLI.

> 🎥 *Demo GIF coming soon (preference & resume setup → real browser collection → resume-aware scoring → interactive offline HTML shortlist with one-click greeting copy)*

```text
Your AI Host (Claude Code / Cursor / Codex / DSH)
        │  China market diagnosis / preference interview / resume-aware scoring
        │  11 MCP tools (file-backed for low token usage) or CLI
        ▼
  boss-job-agent (Node ≥ 20, zero runtime deps, npm: dsh-boss-job)
        ├─ Isolated Chrome / Edge profile (never touches your daily browser)
        ├─ Native WebSocket CDP → same-origin API for plaintext salaries
        ├─ Local resume.md / qa.json / tracker.json (daily incremental dedup)
        └─ Market stats → rate-limited JD fetch → report.html + report.md
```

## Highlights

- **Multi-host ready**: One zero-dependency core exposing **Skill**, **MCP Server (11 tools)**, and **CLI** for Claude Code, Cursor, Codex, DSH, and any MCP client.
- **Resume-aware scoring & tailored greetings**: Keep your `resume.md` and `qa.json` strictly on local disk; your AI scores JDs against your actual background, surfaces skill gaps, and drafts tailored recruiter opening messages.
- **Zero-dependency interactive HTML report**: Double-click `report.html` offline to filter, search, sort by score/salary/recruiter activity, expand JDs, **one-click copy greeting drafts**, and mark jobs as applied/ignored with JSON status export.
- **Daily incremental deduplication (`--only-new` / `onlyNew`)**: Persists seen and applied jobs in `tracker.json` so daily runs only surface newly posted openings.
- **Market-backed career diagnosis (China context)**: Built-in China job-market knowledge base + deterministic `marketSummary` stats to compare candidate directions using real Boss Zhipin listings.
- **Zero runtime dependencies**: Pure Node.js ESM (≥ 20), Chrome & Microsoft Edge support, no Playwright/Puppeteer, no extra LLM API key.

## Quick Start

Requires **Node.js ≥ 20** and **Google Chrome** or **Microsoft Edge**.

```bash
# Claude Code (recommended)
npx dsh-boss-job setup --host claude
claude mcp add boss-job -- npx -y dsh-boss-job mcp

# Cursor / Codex
npx dsh-boss-job setup --host cursor   # or --host codex

# DSH (DeepSeek Harness)
dsh plugin --profile desktop add dsh-boss-job
```

Standalone CLI workflow:

```bash
npx dsh-boss-job doctor
npx dsh-boss-job login
npx dsh-boss-job resume import --file my-resume.md
npx dsh-boss-job search --queries "Product Manager,AI PM" --cities "Hangzhou,Shanghai" --only-new
npx dsh-boss-job market --input <search.json>
npx dsh-boss-job filter --input <search.json>
npx dsh-boss-job detail --input <filtered.json> --limit 15
npx dsh-boss-job export --input <details.json> --evaluation <eval.json>
npx dsh-boss-job track --status applied --ids <id1,id2>
```

## MCP Tools (11)

`boss_doctor` · `boss_login` · `boss_search` · `boss_filter` · `boss_detail` · `boss_prefs_get` · `boss_prefs_set` · `boss_resume_get` · `boss_resume_set` · `boss_track` · `boss_export`

## Privacy & Compliance

- All runtime data (resume, Q&A baseline, tracker, reports, browser profile) stays locally under `~/.dsh-boss-job/` (override via `BOSS_JOB_HOME`). No cloud upload, no telemetry.
- Current release is strictly read-only, rate-limited (2.5–4.5s), and halts on security challenges. Please respect Boss Zhipin's Terms of Service.

## Roadmap

- [x] **v0.6.0**: Chrome & Edge support, CLI/MCP parity fixes, new `boss_filter` tool, file-backed low-token MCP pipeline
- [x] **v0.6.5**: Enhanced China job-market career diagnosis + `market` stats engine backed by live Boss Zhipin data
- [x] **v0.7.0**: Local resume/Q&A baseline, resume-aware scoring & tailored greetings, zero-dependency interactive HTML report, daily incremental deduplication & status tracking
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
