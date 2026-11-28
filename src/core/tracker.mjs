/**
 * Persistent job tracker (`~/.dsh-boss-job/tracker.json`).
 * Powers daily incremental deduplication (`--only-new` / `onlyNew`) and
 * tracks application progress (`seen` / `applied` / `ignored` / `interview`).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { trackerFile } from './paths.mjs';

export const VALID_STATUSES = ['seen', 'applied', 'ignored', 'interview'];

export const DEFAULT_TRACKER = {
  version: 1,
  jobs: {},
};

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function isoNow(now) {
  return typeof now === 'string' ? now : new Date(now ?? Date.now()).toISOString();
}

export function loadTracker(env = process.env, { warn = () => {} } = {}) {
  const file = trackerFile(env);
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || typeof parsed.jobs !== 'object' || parsed.jobs === null) {
      return clone(DEFAULT_TRACKER);
    }
    return { version: parsed.version || 1, jobs: parsed.jobs };
  } catch (err) {
    if (err && err.code === 'ENOENT') return clone(DEFAULT_TRACKER);
    warn(`追踪文件损坏，已重置为空：${err.message}`);
    return clone(DEFAULT_TRACKER);
  }
}

export function saveTracker(tracker, env = process.env) {
  const file = trackerFile(env);
  mkdirSync(dirname(file), { recursive: true });
  const payload = { version: 1, jobs: tracker?.jobs || {} };
  writeFileSync(file, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  return file;
}

/**
 * Record fetched jobs into tracker.json while annotating each job with
 * `isNew` and `trackStatus`. Existing user statuses (`applied`/`ignored`/`interview`)
 * are always preserved.
 */
export function recordSeen(jobs = [], env = process.env, { now = Date.now(), warn = () => {} } = {}) {
  const tracker = loadTracker(env, { warn });
  const ts = isoNow(now);
  const annotated = [];
  const fresh = [];
  let seenCount = 0;

  for (const job of jobs || []) {
    const id = job && job.id ? String(job.id).trim() : '';
    if (!id) {
      annotated.push(job);
      fresh.push(job);
      continue;
    }
    const prev = tracker.jobs[id];
    const isNew = !prev;
    const status = prev?.status || 'seen';
    tracker.jobs[id] = {
      id,
      status,
      title: job.title || prev?.title || '',
      company: job.company || prev?.company || '',
      salary: job.salary || job.salaryRaw || prev?.salary || '',
      city: job.city || job.searchCity || prev?.city || '',
      url: job.url || prev?.url || `[https://www.zhipin.com/job_detail/$](https://www.zhipin.com/job_detail/$){id}.html`,
      note: prev?.note || '',
      firstSeenAt: prev?.firstSeenAt || ts,
      lastSeenAt: ts,
      updatedAt: prev?.updatedAt || ts,
    };
    const enriched = { ...job, isNew, trackStatus: status };
    annotated.push(enriched);
    if (isNew) fresh.push(enriched);
    else seenCount++;
  }

  const file = saveTracker(tracker, env);
  return {
    file,
    annotated,
    fresh,
    totalCount: annotated.length,
    freshCount: fresh.length,
    seenCount,
  };
}

/** Update status (`seen`/`applied`/`ignored`/`interview`) for one or more job IDs. */
export function markJobStatus(ids = [], status, { note, env = process.env, now = Date.now(), warn = () => {} } = {}) {
  if (!VALID_STATUSES.includes(status)) {
    throw new Error(`无效状态：${status}（可选：${VALID_STATUSES.join(' / ')}）`);
  }
  const uniqueIds = [...new Set((ids || []).map((s) => String(s || '').trim()).filter(Boolean))];
  if (!uniqueIds.length) throw new Error('ids 不能为空');

  const tracker = loadTracker(env, { warn });
  const ts = isoNow(now);
  const updated = [];
  for (const id of uniqueIds) {
    const prev = tracker.jobs[id] || {
      id,
      title: '',
      company: '',
      salary: '',
      city: '',
      url: `[https://www.zhipin.com/job_detail/$](https://www.zhipin.com/job_detail/$){id}.html`,
      firstSeenAt: ts,
      lastSeenAt: ts,
    };
    tracker.jobs[id] = {
      ...prev,
      status,
      note: note !== undefined ? String(note) : (prev.note || ''),
      updatedAt: ts,
    };
    updated.push(tracker.jobs[id]);
  }
  const file = saveTracker(tracker, env);
  return { file, count: updated.length, status, updated };
}

/**
 * Import status map exported from report.html (e.g. `{ "jobId": "applied" }`
 * or `{ statuses: { "jobId": "applied" } }`).
 */
export function importStatuses(payload, { env = process.env, now = Date.now(), warn = () => {} } = {}) {
  const map = payload && typeof payload.statuses === 'object' ? payload.statuses : payload;
  if (!map || typeof map !== 'object' || Array.isArray(map)) {
    throw new Error('无法识别状态导入格式：需要 { [jobId]: status } 或 { statuses: { ... } }');
  }
  const tracker = loadTracker(env, { warn });
  const ts = isoNow(now);
  let updatedCount = 0;
  let skippedCount = 0;

  for (const [rawId, rawVal] of Object.entries(map)) {
    const id = String(rawId || '').trim();
    const status = typeof rawVal === 'string' ? rawVal : rawVal?.status;
    const note = typeof rawVal === 'object' && rawVal !== null ? rawVal.note : undefined;
    if (!id || !VALID_STATUSES.includes(status)) {
      skippedCount++;
      continue;
    }
    const prev = tracker.jobs[id] || {
      id,
      title: '',
      company: '',
      salary: '',
      city: '',
      url: `[https://www.zhipin.com/job_detail/$](https://www.zhipin.com/job_detail/$){id}.html`,
      firstSeenAt: ts,
      lastSeenAt: ts,
    };
    tracker.jobs[id] = {
      ...prev,
      status,
      note: note !== undefined ? String(note) : (prev.note || ''),
      updatedAt: ts,
    };
    updatedCount++;
  }
  const file = saveTracker(tracker, env);
  return { file, updatedCount, skippedCount };
}

export function getTrackerStats(tracker) {
  const counts = { total: 0, seen: 0, applied: 0, ignored: 0, interview: 0 };
  for (const item of Object.values(tracker?.jobs || {})) {
    counts.total++;
    const st = VALID_STATUSES.includes(item?.status) ? item.status : 'seen';
    counts[st]++;
  }
  return counts;
}

export function listTrackedJobs(tracker, { status = null, limit = 50 } = {}) {
  const all = Object.values(tracker?.jobs || {});
  const filtered = status ? all.filter((j) => j.status === status) : all;
  filtered.sort((a, b) => String(b.updatedAt || b.lastSeenAt || '').localeCompare(String(a.updatedAt || a.lastSeenAt || '')));
  return filtered.slice(0, Math.max(1, Number(limit || 50)));
}
