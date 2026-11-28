import { homedir } from 'node:os';
import { join } from 'node:path';

/**
 * Root of all runtime data. `BOSS_JOB_HOME` overrides for tests and power users.
 * Never touches the user's real Chrome profile directory.
 */
export function dataDir(env = process.env) {
  return env.BOSS_JOB_HOME || join(homedir(), '.dsh-boss-job');
}

/** Dedicated Chrome/Edge profile owned by this tool. */
export function profileDir(env = process.env) {
  return join(dataDir(env), 'chrome-profile');
}

/** One directory per crawl batch: jobs/<timestamp>/{search,filtered,details}.json. */
export function jobsDir(ts, env = process.env) {
  return join(dataDir(env), 'jobs', ts);
}

/** One directory per report batch: reports/<timestamp>/report.{md,html,json}. */
export function reportsDir(ts, env = process.env) {
  return join(dataDir(env), 'reports', ts);
}

/** One directory per chat inbox snapshot: chats/<timestamp>/inbox.json. */
export function chatsDir(ts, env = process.env) {
  return join(dataDir(env), 'chats', ts);
}

/** Append-only audit log of replies sent via chat reply. */
export function replyLogFile(env = process.env) {
  return join(dataDir(env), 'chats', 'reply-log.jsonl');
}

/** User preferences produced by the interview flow. */
export function prefsFile(env = process.env) {
  return join(dataDir(env), 'preferences.json');
}

/** Local Markdown/plain-text resume for resume-aware scoring and tailored greetings. */
export function resumeFile(env = process.env) {
  return join(dataDir(env), 'resume.md');
}

/** Structured candidate Q&A baseline (availability, salary, highlights, bottom lines). */
export function qaFile(env = process.env) {
  return join(dataDir(env), 'qa.json');
}

/** Persistent job tracker for daily incremental deduplication and application status. */
export function trackerFile(env = process.env) {
  return join(dataDir(env), 'tracker.json');
}

/** Daily rate-limit counters and safety fuse configuration. */
export function safetyFile(env = process.env) {
  return join(dataDir(env), 'safety.json');
}

/** Browser PID / CDP endpoint / profile path for the live instance. */
export function runtimeFile(env = process.env) {
  return join(dataDir(env), 'runtime.json');
}
