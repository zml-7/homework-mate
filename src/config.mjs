import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { clampNumber, ensureDir, maskSecret, normalizeBaseUrl, readJsonFile, writeJsonFile } from './util.mjs';

export const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
export const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
ensureDir(DATA_DIR);

export const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
export const SECRETS_FILE = path.join(DATA_DIR, 'secrets.json');
export const SESSION_FILE = path.join(DATA_DIR, 'session.json');
export const WORK_RUN_FILE = path.join(DATA_DIR, 'last-run.json');
export const DEMO_WORKS_FILE = path.join(DATA_DIR, 'demo-works.json');
export const WORKS_FILE = path.join(DATA_DIR, 'works.json');

export const DEFAULT_CONFIG = Object.freeze({
  ai: {
    provider: 'deepseek',
    baseUrl: 'https://api.deepseek.com',
    model: 'deepseek-chat',
  },
  chaoxing: {
    username: '',
    demo: true,
    maxCourses: 10,
  },
  run: {
    autoSubmit: false,
    confirmSubjective: true,
    targetAccuracy: 99,
    highAccuracy: true,
    timeoutSec: 120,
  },
});

function mergeConfig(base, patch = {}) {
  return {
    ai: { ...base.ai, ...(patch.ai || {}) },
    chaoxing: { ...base.chaoxing, ...(patch.chaoxing || {}) },
    run: { ...base.run, ...(patch.run || {}) },
  };
}

export function loadConfig() {
  const raw = readJsonFile(CONFIG_FILE, {}) || {};
  return mergeConfig(structuredClone(DEFAULT_CONFIG), raw);
}

export function saveConfig(config) {
  writeJsonFile(CONFIG_FILE, config, 0o600);
  return config;
}

export function loadSecrets() {
  const raw = readJsonFile(SECRETS_FILE, {}) || {};
  return { apiKey: String(raw.apiKey || ''), password: String(raw.password || '') };
}

export function saveSecrets(secrets) {
  writeJsonFile(SECRETS_FILE, secrets, 0o600);
  return secrets;
}

export function publicConfig(config, secrets) {
  return {
    ai: {
      provider: config.ai.provider,
      baseUrl: config.ai.baseUrl,
      model: config.ai.model,
      hasApiKey: Boolean(secrets.apiKey),
      apiKeyHint: maskSecret(secrets.apiKey),
    },
    chaoxing: {
      hasUsername: Boolean(config.chaoxing.username),
      usernameHint: maskSecret(config.chaoxing.username),
      demo: Boolean(config.chaoxing.demo),
      maxCourses: config.chaoxing.maxCourses,
      hasPassword: Boolean(secrets.password),
    },
    run: { ...config.run },
  };
}

const PROVIDERS = new Set(['deepseek', 'qwen', 'moonshot', 'openai', 'custom']);

export function updateConfig(patch = {}) {
  const config = loadConfig();
  const secrets = loadSecrets();
  const aiPatch = patch.ai && typeof patch.ai === 'object' ? patch.ai : {};
  const cxPatch = patch.chaoxing && typeof patch.chaoxing === 'object' ? patch.chaoxing : {};
  const runPatch = patch.run && typeof patch.run === 'object' ? patch.run : {};

  if (aiPatch.provider != null && PROVIDERS.has(String(aiPatch.provider))) config.ai.provider = String(aiPatch.provider);
  if (aiPatch.baseUrl != null) config.ai.baseUrl = normalizeBaseUrl(aiPatch.baseUrl) || config.ai.baseUrl;
  if (aiPatch.model != null && String(aiPatch.model).trim()) config.ai.model = String(aiPatch.model).trim().slice(0, 120);
  if (aiPatch.apiKey && String(aiPatch.apiKey).trim()) secrets.apiKey = String(aiPatch.apiKey).trim();
  if (aiPatch.clearKey === true || aiPatch.apiKey === '') {
    if (aiPatch.clearKey === true) secrets.apiKey = '';
  }

  if (cxPatch.username != null) config.chaoxing.username = String(cxPatch.username).trim().slice(0, 80);
  if (cxPatch.demo != null) config.chaoxing.demo = Boolean(cxPatch.demo);
  if (cxPatch.maxCourses != null) config.chaoxing.maxCourses = clampNumber(cxPatch.maxCourses, 1, 30, config.chaoxing.maxCourses);
  if (cxPatch.password && String(cxPatch.password).trim()) secrets.password = String(cxPatch.password).trim();
  if (cxPatch.clearPassword === true) secrets.password = '';

  if (runPatch.autoSubmit != null) config.run.autoSubmit = Boolean(runPatch.autoSubmit);
  if (runPatch.confirmSubjective != null) config.run.confirmSubjective = Boolean(runPatch.confirmSubjective);
  if (runPatch.highAccuracy != null) config.run.highAccuracy = Boolean(runPatch.highAccuracy);
  if (runPatch.targetAccuracy != null) {
    const allowed = [99, 90, 80, 60, 30];
    const n = Number(runPatch.targetAccuracy);
    config.run.targetAccuracy = allowed.includes(n) ? n : config.run.targetAccuracy;
  }
  if (runPatch.timeoutSec != null) config.run.timeoutSec = clampNumber(runPatch.timeoutSec, 30, 300, config.run.timeoutSec);

  saveConfig(config);
  saveSecrets(secrets);
  return { config, secrets };
}

export function resetLocalData() {
  for (const file of [CONFIG_FILE, SECRETS_FILE, SESSION_FILE, WORK_RUN_FILE, DEMO_WORKS_FILE, WORKS_FILE]) {
    try { fs.rmSync(file, { force: true }); } catch {}
  }
}
