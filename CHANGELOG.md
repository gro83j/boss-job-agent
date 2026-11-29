# Changelog

All notable changes to **boss-job-agent** (npm: `dsh-boss-job`) are documented in this file.

## [0.8.1] - 2026-11-29

### Docs & Community
- Added clean SVG architecture & workflow diagram (`assets/workflow.svg`) to both Chinese and English READMEs.
- Added `CHANGELOG.md` and structured GitHub Issue templates (Bug report & Feature/Platform request).
- Synced npm release (`dsh-boss-job@0.8.1`), GitHub Release, and DSH plugin marketplace entry.

## [0.8.0] - 2026-11-29

### Added
- **Safeguarded auto-greeting (`apply` / `boss_apply_plan` / `boss_apply_run`)**:
  - Dry-run preview by default; explicit `--confirm` / `confirm: true` required to click "立即沟通".
  - Automatic deduplication against `tracker.json` and page `data-isfriend` / "继续沟通" state.
  - Built-in daily cap (`safety.json`, default 30, hard max 50), 8–15s randomized delays, and instant circuit-breaker on CAPTCHA, platform daily limit, or session expiry.
- **AI-assisted HR recruiter chat (`chat inbox|read|reply` / `boss_chat_inbox` / `boss_chat_thread` / `boss_chat_reply`)**:
  - Same-origin inbox API + DOM fallback with automatic message triage.
  - Code-enforced **human-handoff gate**: hard-blocks automated replies whenever an HR asks about interviews, salary negotiation, WeChat/phone exchange, schedule/contract bottom lines, or rejection (unless explicitly overridden via `confirmHandoff`).
  - Append-only reply audit log (`~/.dsh-boss-job/chats/reply-log.jsonl`).
- **Safety quota command (`safety`)** to inspect and tune daily greet/reply caps and minimum apply score.
- Expanded `search.mjs` to preserve `securityId`, `lid`, and `encryptBossId` from the same-origin joblist API.
- Added `skills/boss-job/references/flows/phase5-apply-chat.md` and expanded MCP toolset to **16 tools**.

## [0.7.0] - 2026-11-29

### Added
- **Local candidate profile (`resume` / `boss_resume_get` / `boss_resume_set`)**: stores `resume.md` and structured `qa.json` strictly on local disk for resume-aware JD scoring and tailored opening messages.
- **Zero-dependency single-file interactive HTML report (`report.html`)**: offline filtering, search, sorting by score/salary/recruiter activity, expandable JD viewer, one-click greeting copy, and local applied/ignored marking with JSON export.
- **Daily incremental deduplication & tracker (`track` / `boss_track` / `--only-new`)**: persists seen/applied/ignored/interview statuses in `tracker.json`.

## [0.6.5] - 2026-11-29

### Added
- **China job-market career diagnosis (`phase05-career.md` + `references/knowledge/cn-job-market.md`)**: 4-persona triage (students/grads, 1–3 yr switchers, 3+ yr/gap, cross-city movers), city industry-cluster reference, hiring-channel guidance, and common hiring red-flag patterns.
- **Deterministic market stats engine (`market` / `boss_search.marketSummary`)**: computes salary medians, recruiter online ratio, experience/degree distributions, and risk signals (outsourcing, sales-like, trainee, wide salary spread, schedule risks) from live Boss Zhipin listings.

## [0.6.0] - 2026-11-29

### Changed & Fixed
- Renamed GitHub repository to `gro83j/boss-job-agent` while preserving npm package name `dsh-boss-job` for backwards compatibility with DSH and existing users.
- Added **Microsoft Edge** fallback alongside Google Chrome and wired up `CHROME_PATH`, `--chrome`, and `BOSS_JOB_PORT`.
- Fixed CLI/docs parity (`detail --input --limit`, `export --evaluation`) and dynamic `activeDays` filtering.
- Added `boss_filter` MCP tool and converted MCP pipeline (`boss_search` → `boss_filter` → `boss_detail` → `boss_export`) to file-backed path chaining to reduce LLM token usage.

## [0.5.1] - 2026-11-26

- Initial public release with zero-dependency CDP core, Skill + CLI + 7 MCP tools, and DSH bundle support.
