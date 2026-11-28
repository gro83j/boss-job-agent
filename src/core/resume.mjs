/**
 * Local candidate resume (`resume.md`) and structured Q&A baseline (`qa.json`).
 * Stays strictly on disk under `~/.dsh-boss-job/` — never uploaded anywhere.
 * Used for resume-aware JD scoring, tailored HR greeting drafts, and future HR chat.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { qaFile, resumeFile } from './paths.mjs';

export const DEFAULT_QA = {
  version: 1,
  currentStatus: '',
  availability: '',
  expectedSalary: '',
  leaveReason: '',
  highlights: [],
  bottomLines: [],
  customFaq: {},
};

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

/** Read local resume.md; returns empty string when absent. */
export function loadResume(env = process.env) {
  const file = resumeFile(env);
  try {
    return readFileSync(file, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') return '';
    throw err;
  }
}

/** Write local resume.md (UTF-8) and return its path. */
export function saveResume(text, env = process.env) {
  const file = resumeFile(env);
  mkdirSync(dirname(file), { recursive: true });
  const normalized = String(text ?? '').replace(/\r\n/g, '\n').trim();
  writeFileSync(file, normalized ? normalized + '\n' : '', 'utf8');
  return file;
}

/** Read qa.json; missing or corrupt file falls back to DEFAULT_QA copy. */
export function loadQa(env = process.env, { warn = () => {} } = {}) {
  const file = qaFile(env);
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8'));
    return mergeQa(clone(DEFAULT_QA), raw || {});
  } catch (err) {
    if (err && err.code === 'ENOENT') return clone(DEFAULT_QA);
    warn(`问答底稿文件损坏，已使用默认值：${err.message}`);
    return clone(DEFAULT_QA);
  }
}

/** Write qa.json (UTF-8) and return its path. */
export function saveQa(qa, env = process.env) {
  const file = qaFile(env);
  mkdirSync(dirname(file), { recursive: true });
  const normalized = mergeQa(clone(DEFAULT_QA), qa || {});
  writeFileSync(file, JSON.stringify(normalized, null, 2) + '\n', 'utf8');
  return file;
}

/** Merge Q&A patches: dedupe array lists and shallow-merge customFaq. */
export function mergeQa(base, patch) {
  const src = base || clone(DEFAULT_QA);
  const delta = patch || {};
  const merged = { ...src, ...delta };
  for (const key of ['highlights', 'bottomLines']) {
    if (Array.isArray(src[key]) || Array.isArray(delta[key])) {
      merged[key] = [
        ...new Set(
          [...(Array.isArray(src[key]) ? src[key] : []), ...(Array.isArray(delta[key]) ? delta[key] : [])]
            .map((s) => String(s || '').trim())
            .filter(Boolean),
        ),
      ];
    }
  }
  if (src.customFaq || delta.customFaq) {
    merged.customFaq = {
      ...(src.customFaq && typeof src.customFaq === 'object' ? src.customFaq : {}),
      ...(delta.customFaq && typeof delta.customFaq === 'object' ? delta.customFaq : {}),
    };
  }
  return merged;
}

/** Return combined resume + Q&A snapshot with presence metadata. */
export function loadCandidateProfile(env = process.env, { warn = () => {} } = {}) {
  const rFile = resumeFile(env);
  const qFile = qaFile(env);
  const resume = loadResume(env);
  const qa = loadQa(env, { warn });
  return {
    hasResume: resume.trim().length > 0,
    resumeChars: resume.length,
    resumeFile: rFile,
    resume,
    hasQa: existsSync(qFile),
    qaFile: qFile,
    qa,
  };
}
