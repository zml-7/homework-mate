import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config.mjs';

const USAGE_FILE = path.join(DATA_DIR, 'ai-usage.json');
const CATEGORIES = ['video', 'work', 'test', 'other'];

function emptyFlat() {
  return {
    calls: 0,
    promptTokens: 0,
    completionTokens: 0,
    cacheHitTokens: 0,
    cacheMissTokens: 0,
    totalTokens: 0,
    costCny: 0,
    unknownCalls: 0,
    unpricedCalls: 0,
  };
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function normalizeFlat(input = {}) {
  const b = emptyFlat();
  for (const key of Object.keys(b)) b[key] = num(input?.[key]);
  return b;
}

function emptyBucket() {
  return {
    ...emptyFlat(),
    categories: Object.fromEntries(CATEGORIES.map((c) => [c, emptyFlat()])),
  };
}

function normalizeBucket(input = {}) {
  const b = emptyBucket();
  const flat = normalizeFlat(input);
  for (const key of Object.keys(emptyFlat())) b[key] = flat[key];
  const hadCategories = input?.categories && typeof input.categories === 'object';
  for (const c of CATEGORIES) b.categories[c] = normalizeFlat(input?.categories?.[c]);
  // 旧账本没有分类：把它放进 other，不冒充刷视频或考试作业。
  if (!hadCategories && flat.calls > 0) b.categories.other = normalizeFlat(flat);
  return b;
}

function chinaDate(now = new Date()) {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

// DeepSeek official pricing (CNY / 1M tokens), checked 2026-12-16.
// deepseek-chat is currently served by deepseek-flash; both use the Flash rate.
const DEEPSEEK_PRICES = {
  flash: {
    offPeak: { cacheHit: 0.02, cacheMiss: 1, output: 4 },
    peak: { cacheHit: 0.04, cacheMiss: 2, output: 8 },
  },
  pro: {
    offPeak: { cacheHit: 0.15, cacheMiss: 4.5, output: 13.5 },
    peak: { cacheHit: 0.30, cacheMiss: 9, output: 27 },
  },
};

function isChinaPeak(now) {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Shanghai', weekday: 'short', hour: '2-digit', hour12: false,
    }).formatToParts(now);
    const weekday = parts.find((p) => p.type === 'weekday')?.value || '';
    const hour = Number(parts.find((p) => p.type === 'hour')?.value || 0);
    if (!['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].includes(weekday)) return false;
    return (hour >= 9 && hour < 12) || (hour >= 14 && hour < 18);
  } catch {
    return false;
  }
}

export function estimateAICost({ model = '', baseUrl = '', usage = null, at = new Date() } = {}) {
  if (!usage || typeof usage !== 'object') return null;
  const m = String(model || '').toLowerCase();
  if (!/deepseek/i.test(String(baseUrl || '')) && !m.startsWith('deepseek')) return null;
  let table;
  if (m === 'deepseek-v4-pro') table = DEEPSEEK_PRICES.pro;
  else if (m === 'deepseek-chat' || m === 'deepseek-reasoner' || m === 'deepseek-flash' || m === 'deepseek-v4-flash' || m === 'deepseek-v4-flash-vision-exp') table = DEEPSEEK_PRICES.flash;
  else return null;
  const prompt = num(usage.prompt_tokens ?? usage.input_tokens);
  const completion = num(usage.completion_tokens ?? usage.output_tokens);
  const hit = num(usage.prompt_cache_hit_tokens ?? usage.prompt_tokens_details?.cached_tokens);
  const miss = num(usage.prompt_cache_miss_tokens) || Math.max(0, prompt - hit);
  const rate = isChinaPeak(at) ? table.peak : table.offPeak;
  return (hit * rate.cacheHit + miss * rate.cacheMiss + completion * rate.output) / 1_000_000;
}

function emptyLedger() {
  return { version: 2, since: new Date().toISOString(), updatedAt: null, days: {}, totals: {} };
}

function readLedger() {
  try {
    const parsed = JSON.parse(fs.readFileSync(USAGE_FILE, 'utf8'));
    if (!parsed || typeof parsed !== 'object') return emptyLedger();
    return {
      version: 2,
      since: parsed.since || new Date().toISOString(),
      updatedAt: parsed.updatedAt || null,
      days: parsed.days && typeof parsed.days === 'object' ? parsed.days : {},
      totals: parsed.totals && typeof parsed.totals === 'object' ? parsed.totals : {},
    };
  } catch {
    return emptyLedger();
  }
}

function writeLedger(ledger) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${USAGE_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(ledger, null, 2));
  fs.renameSync(tmp, USAGE_FILE);
}

function addUsage(bucket, usage, costCny = null) {
  bucket.calls += 1;
  if (usage && typeof usage === 'object' && Object.keys(usage).length) {
    const prompt = num(usage.prompt_tokens ?? usage.input_tokens);
    const completion = num(usage.completion_tokens ?? usage.output_tokens);
    const cacheHit = num(usage.prompt_cache_hit_tokens ?? usage.prompt_tokens_details?.cached_tokens);
    const cacheMiss = num(usage.prompt_cache_miss_tokens) || Math.max(0, prompt - cacheHit);
    const total = num(usage.total_tokens) || prompt + completion;
    bucket.promptTokens += prompt;
    bucket.completionTokens += completion;
    bucket.cacheHitTokens += cacheHit;
    bucket.cacheMissTokens += cacheMiss;
    bucket.totalTokens += total;
    if (costCny === null || costCny === undefined) bucket.unpricedCalls += 1;
    else bucket.costCny += costCny;
  } else {
    bucket.unknownCalls += 1;
  }
}

export function recordAIUsage({ model = '', baseUrl = '', usage = null, category = 'other' } = {}) {
  if (process.env.HM_AI_USAGE_DISABLED === '1') return;
  const cat = CATEGORIES.includes(category) ? category : 'other';
  const now = new Date();
  const ledger = readLedger();
  const day = chinaDate(now);
  if (!ledger.since) ledger.since = now.toISOString();
  const bucket = normalizeBucket(ledger.days[day]);
  const totalBucket = normalizeBucket(ledger.totals);
  const costCny = estimateAICost({ model, baseUrl, usage, at: now });
  addUsage(bucket, usage, costCny);
  addUsage(bucket.categories[cat], usage, costCny);
  addUsage(totalBucket, usage, costCny);
  addUsage(totalBucket.categories[cat], usage, costCny);
  ledger.days[day] = bucket;
  ledger.totals = totalBucket;
  ledger.updatedAt = now.toISOString();
  try { writeLedger(ledger); } catch {}
  return { day, category: cat, model, baseUrl };
}

export function getAIUsageSummary(now = new Date()) {
  const ledger = readLedger();
  const day = chinaDate(now);
  return {
    since: ledger.since,
    updatedAt: ledger.updatedAt,
    date: day,
    daysTracked: Object.keys(ledger.days || {}).length,
    today: normalizeBucket((ledger.days || {})[day]),
    totals: normalizeBucket(ledger.totals),
  };
}

export { CATEGORIES };
