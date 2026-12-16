import { icon, LOGO_SVG } from './js/icons.js';

/* ==========================================================================
   constants & helpers
   ========================================================================== */

const VIEWS = ['home', 'works', 'run', 'video', 'key', 'me'];
const NAV_ITEMS = [
  { id: 'home', label: '工作台', icon: 'home' },
  { id: 'works', label: '作业', icon: 'tasks' },
  { id: 'run', label: '运行', icon: 'play' },
  { id: 'video', label: '视频', icon: 'video' },
  { id: 'key', label: 'Key', icon: 'key' },
  { id: 'me', label: '我的', icon: 'user' },
];

const PROVIDERS = {
  deepseek: { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat' },
  qwen: { label: '通义千问', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
  moonshot: { label: 'Kimi', baseUrl: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k' },
  openai: { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  custom: { label: '自定义接口', baseUrl: '', model: '' },
};

const KIND_META = {
  quiz: { label: '客观题', cls: 'blue' },
  subjective: { label: '主观题', cls: 'violet' },
  mixed: { label: '混合题', cls: 'amber' },
  attach: { label: '附件题', cls: 'violet' },
  unknown: { label: '待识别', cls: 'gray' },
};

const TYPE_LABEL = { single: '单选', multi: '多选', judge: '判断', blank: '填空', short: '主观', other: '其他', attach: '附件' };

const RUN_STATUS = {
  running: { label: '运行中', cls: 'running' },
  paused: { label: '已暂停', cls: 'paused' },
  awaiting: { label: '等待确认', cls: 'awaiting' },
  done: { label: '已完成', cls: 'done' },
  stopped: { label: '已停止', cls: 'stopped' },
};

const TASK_META = {
  queued: { label: '排队中', icon: 'clock', cls: '' },
  running: { label: '进行中', icon: 'loader', cls: 'running' },
  awaiting: { label: '待确认', icon: 'alert', cls: 'awaiting' },
  saved: { label: '待提交', icon: 'flag', cls: 'saved' },
  done: { label: '已提交', icon: 'check', cls: 'done' },
  failed: { label: '失败', icon: 'x', cls: 'failed' },
  skipped: { label: '已跳过', icon: 'skip', cls: '' },
};

const ACTIVE_RUN = ['running', 'paused', 'awaiting'];
const TERMINAL_TASK = ['done', 'failed', 'skipped', 'saved'];

const EMPTY_STATE = {
  ok: true,
  version: '1.7.7',
  config: {
    ai: { provider: 'deepseek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat', hasApiKey: false, apiKeyHint: '' },
    chaoxing: { hasUsername: false, usernameHint: '', demo: true, maxCourses: 10, hasPassword: false },
    run: { autoSubmit: false, confirmSubjective: true, targetAccuracy: 99, highAccuracy: true, timeoutSec: 120 },
  },
  session: { loggedIn: false, mode: 'demo', uid: '', demoLoggedIn: false, realLoggedIn: false },
  works: [],
  run: {
    id: null, status: 'idle', engine: 'demo', startedAt: null, endedAt: null, pausedAt: null,
    tasks: [], logs: [], awaiting: null, settings: null,
    stats: { total: 0, done: 0, saved: 0, failed: 0, skipped: 0, awaiting: 0, queued: 0, running: 0, progress: 0 },
  },
  dataDir: '',
};

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function emptyRunObj() {
  return structuredClone(EMPTY_STATE.run);
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function viewFromHash() {
  const v = String(location.hash || '').replace(/^#\/?/, '');
  return VIEWS.includes(v) ? v : null;
}

function loadSelected() {
  try {
    const raw = JSON.parse(localStorage.getItem('hm.selected') || '[]');
    return new Set(Array.isArray(raw) ? raw.map(String) : []);
  } catch {
    return new Set();
  }
}

function saveSelected() {
  try { localStorage.setItem('hm.selected', JSON.stringify([...state.selected])); } catch {}
}

const state = {
  view: 'home',
  data: clone(EMPTY_STATE),
  selected: loadSelected(),
  worksFilter: 'all',
  workCategory: 'all',
  search: '',
  collapsedCourses: new Set(),
  sheet: null,
  pollTimer: null,
  scanTimer: null,
  videoTimer: null,
  lastRunSig: '',
  lastRunStatus: '',
  refreshing: false,
  cxTab: null,
  drafts: { ai: null, login: null },
  aiTest: null,
  aiUsage: null,
  aiUsageLoading: false,
  aiUsageError: '',
  aiUsageTried: false,
  installPrompt: null,
  locks: new Set(),
  ready: false,
};

/* ==========================================================================
   dates / work helpers
   ========================================================================== */

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

function isCompleted(work) {
  return Boolean(work?.completed) || /已完成|已提交|已批阅|待批阅|已批改/.test(String(work?.status || ''));
}

function dueMs(work) {
  if (!work) return null;
  if (work.dueAt) {
    const t = Date.parse(work.dueAt);
    if (Number.isFinite(t)) return t - Date.now();
  }
  const text = String(work.leftText || '');
  let ms = 0;
  let matched = false;
  const d = text.match(/(\d+)\s*天/);
  const h = text.match(/(\d+)\s*(?:小时|時)/);
  const m = text.match(/(\d+)\s*分/);
  if (d) { ms += Number(d[1]) * DAY_MS; matched = true; }
  if (h) { ms += Number(h[1]) * HOUR_MS; matched = true; }
  if (m) { ms += Number(m[1]) * 60 * 1000; matched = true; }
  return matched ? ms : null;
}

function isExpired(work) {
  if (!work || isCompleted(work)) return false;
  if (work.expired) return true;
  const ms = dueMs(work);
  return ms !== null && ms < 0;
}

function isTodo(work) {
  return Boolean(work) && !isCompleted(work) && !isExpired(work);
}

function isSoon(work) {
  const ms = dueMs(work);
  return isTodo(work) && ms !== null && ms <= DAY_MS;
}

function matchesFilter(work, filter) {
  if (filter === 'todo') return isTodo(work);
  if (filter === 'soon') return isSoon(work);
  if (filter === 'done') return isCompleted(work);
  return true;
}

function workCategory(work) {
  if (work?.source === 'chapter-quiz') return 'chapter';
  const label = `${work?.typeLabel || ''} ${work?.name || ''}`;
  if (work?.kind === 'exam' || /考试|试卷|补考|期中|期末/.test(label)) return 'exam';
  return 'homework';
}

function matchesCategory(work, category) {
  return category === 'all' || workCategory(work) === category;
}

function fmtMinutes(totalMinutes) {
  const mins = Math.max(1, Math.round(totalMinutes));
  if (mins < 60) return `剩 ${mins} 分钟`;
  const hours = Math.floor(mins / 60);
  const remMin = mins % 60;
  if (hours < 24) return remMin ? `剩 ${hours} 小时 ${remMin} 分` : `剩 ${hours} 小时`;
  const days = Math.floor(hours / 24);
  const remH = hours % 24;
  return remH ? `剩 ${days} 天 ${remH} 小时` : `剩 ${days} 天`;
}

function fmtLeft(work) {
  if (!work) return '';
  if (isCompleted(work)) return '已完成';
  if (work.expired) return '已截止';
  const ms = dueMs(work);
  if (ms !== null) {
    if (ms <= 0) return '已截止';
    return fmtMinutes(ms / 60000);
  }
  const t = String(work.leftText || '').trim();
  if (!t) return '时间待确认';
  if (/^(剩|已)/.test(t)) return t;
  return `剩 ${t.replace(/^剩余\s*/, '')}`;
}

function dueClass(work) {
  const ms = dueMs(work);
  if (!isTodo(work)) return '';
  if (ms !== null && ms <= 6 * HOUR_MS) return 'soon';
  return '';
}

function kindMeta(kind) {
  return KIND_META[kind] || KIND_META.unknown;
}

function kindBadge(work, useOverride = false) {
  const meta = kindMeta(useOverride ? work.kind : work.kind);
  return `<span class="badge ${meta.cls}">${esc(meta.label)}</span>`;
}

function workTitleBadgeHtml(work) {
  const k = kindMeta(work.kind);
  const parts = [`<span class="badge ${k.cls}">${esc(work.kind === 'unknown' && work.typeLabel && work.typeLabel !== '待识别' ? work.typeLabel : k.label)}</span>`];
  if (isCompleted(work)) {
    parts.push('<span class="badge green">已完成</span>');
    if (work.belowTarget) parts.push(`<span class="badge red">低于${Number.isFinite(Number(work.targetScore)) ? Number(work.targetScore) : 80}分</span>`);
  } else if (isExpired(work)) parts.push('<span class="badge red">已截止</span>');
  else if (work.status && work.status !== '未知状态') parts.push(`<span class="badge gray">${esc(work.status)}</span>`);
  if (work.typeLabel && work.kind !== 'unknown' && work.typeLabel !== k.label && work.typeLabel !== work.status) parts.push(`<span class="badge gray">${esc(work.typeLabel)}</span>`);
  return parts.join('');
}

function sortWorksByDue(works) {
  return works.map((w, i) => ({ w, i })).sort((a, b) => {
    const ta = isTodo(a.w) ? 0 : 1;
    const tb = isTodo(b.w) ? 0 : 1;
    if (ta !== tb) return ta - tb;
    const da = dueMs(a.w);
    const db = dueMs(b.w);
    const va = da === null ? Number.MAX_SAFE_INTEGER : da;
    const vb = db === null ? Number.MAX_SAFE_INTEGER : db;
    if (va !== vb) return va - vb;
    return a.i - b.i;
  }).map((x) => x.w);
}

function findWork(id) {
  return (state.data.works || []).find((w) => String(w.id) === String(id)) || null;
}

function findRunTask(id) {
  return (state.data.run?.tasks || []).find((t) => String(t.id) === String(id)) || null;
}

function fmtDuration(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const p = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${p(m)}:${p(sec)}` : `${p(m)}:${p(sec)}`;
}

function elapsedOf(run) {
  if (!run?.startedAt) return '';
  const end = run.endedAt ? Date.parse(run.endedAt) : Date.now();
  const start = Date.parse(run.startedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return '';
  return `${['done', 'stopped'].includes(run.status) ? '用时' : '已用'} ${fmtDuration((end - start) / 1000)}`;
}

function greeting() {
  const h = new Date().getHours();
  if (h < 6) return '夜深了';
  if (h < 12) return '早上好';
  if (h < 18) return '下午好';
  return '晚上好';
}

function dateText() {
  const d = new Date();
  const week = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  return `${d.getMonth() + 1}月${d.getDate()}日 · ${week[d.getDay()]}`;
}

function isStandalone() {
  return window.matchMedia?.('(display-mode: standalone)')?.matches || window.navigator.standalone === true;
}

function stageIndex(task) {
  if (!task) return -1;
  if (task.stage === 'done' || task.stage === 'saved') return 5;
  const idx = ['fetch', 'solve', 'review', 'fill', 'submit'].indexOf(task.stage);
  if (idx >= 0) return idx;
  if (task.status === 'awaiting') return 2;
  return -1;
}

function stageCaption(run, task) {
  if (!task) return '';
  if (task.status === 'awaiting') return '等待你的确认后继续';
  if (task.status === 'paused') return '已暂停';
  const map = {
    fetch: '正在打开作业并读取题目',
    solve: run?.engine === 'demo' ? '正在生成示例解答' : 'AI 正在逐题作答',
    review: '等待你核对确认',
    fill: '正在把答案填入作业',
    submit: run?.settings?.autoSubmit ? '正在提交作业' : '正在保存作答',
    saved: '作答已保存，等待确认提交',
    done: '提交完成',
    error: '执行失败',
    skipped: '已跳过',
    stopped: '已停止',
  };
  return map[task.stage] || (task.status === 'running' ? '正在处理' : '等待开始');
}

function displayAnswer(value, type) {
  if (Array.isArray(value)) {
    if (value.length <= 1) return String(value[0] ?? '');
    return value.map((v, i) => `第${i + 1}空：${v}`).join('\n');
  }
  if (value == null) return '';
  return String(value);
}

function formatRich(text) {
  const raw = String(text ?? '');
  const parts = raw.split(/```(?:[\w+-]+)?\s*\n?([\s\S]*?)```/g);
  let html = '';
  for (let i = 0; i < parts.length; i++) {
    if (i % 2 === 1) {
      html += `<pre class="code-block">${esc(parts[i].replace(/\n$/, ''))}</pre>`;
    } else {
      const t = parts[i].replace(/^\n+|\n+$/g, '');
      if (t) html += esc(t).replace(/\n/g, '<br>');
    }
  }
  return html || '<span class="muted">（空）</span>';
}

function providerLabel(provider) {
  return (PROVIDERS[provider] || PROVIDERS.custom).label;
}

/* ==========================================================================
   api & state
   ========================================================================== */

async function api(path, body, method) {
  const opts = { method: method || (body === undefined ? 'GET' : 'POST'), headers: { Accept: 'application/json' } };
  if (body !== undefined && opts.method !== 'GET' && opts.method !== 'HEAD') {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(path, opts);
  } catch {
    const err = new Error('无法连接本机服务，请确认作业助手服务正在运行');
    err.code = 'NETWORK';
    throw err;
  }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : {}; } catch { data = null; }
  if (!res.ok || (data && data.ok === false)) {
    const err = new Error((data && data.error) || `请求失败（${res.status}）`);
    err.code = data?.code;
    err.hint = data?.hint;
    err.status = res.status;
    throw err;
  }
  if (!data || typeof data !== 'object') throw new Error('本机服务返回了无法识别的内容');
  return data;
}

function fmtCount(n) {
  return Number(n || 0).toLocaleString('zh-CN');
}

function fmtCny(n) {
  const v = Number(n) || 0;
  if (v <= 0) return '¥0.0000';
  if (v < 0.0001) return `< ¥0.0001`;
  return `¥${v.toFixed(4)}`;
}

function scheduleAIUsageLoad() {
  if (state.aiUsage || state.aiUsageLoading || state.aiUsageTried) return;
  state.aiUsageTried = true;
  loadAIUsage();
}

async function loadAIUsage(force = false) {
  if (state.aiUsageLoading) return;
  state.aiUsageLoading = true;
  state.aiUsageError = '';
  if (state.view === 'me' || state.view === 'key') renderPreserveScroll();
  try {
    const data = await api('/api/ai/usage');
    state.aiUsage = data;
  } catch (err) {
    state.aiUsageError = err?.message || 'Key 用量查询失败';
  } finally {
    state.aiUsageLoading = false;
    if (state.view === 'me' || state.view === 'key') renderPreserveScroll();
  }
}

function aiUsageHTML(aiSaved) {
  const usage = state.aiUsage;
  const loading = state.aiUsageLoading;
  const err = state.aiUsageError;
  const errNote = err ? `<p class="muted-note" style="color:var(--danger)">${esc(err)}</p>` : '';
  if (!usage) {
    if (!loading && !state.aiUsageTried) scheduleAIUsageLoad();
    return `
      <section class="settings-section" id="sec-ai-usage">
        <div class="section-head">
          <h2>Key 使用情况</h2>
          <button type="button" class="link" data-action="refresh-ai-usage" ${loading ? 'disabled' : ''}>${loading ? '查询中…' : '刷新'}</button>
        </div>
        <div class="form-card">
          <p class="muted-note">${loading ? '正在查询 DeepSeek 余额和本机用量…' : '尚未取得 Key 用量信息。'}</p>
          ${errNote}
        </div>
      </section>`;
  }
  const u = usage.usage || {};
  const totals = u.totals || {};
  const today = u.today || {};
  let balanceText = '未配置';
  if (usage.balance?.supported) {
    if (usage.balance.error) balanceText = usage.balance.error;
    else {
      const cur = usage.balance.currency === 'CNY' ? '¥' : `${usage.balance.currency || ''} `;
      balanceText = `${cur}${Number(usage.balance.total || 0).toFixed(2)}`;
    }
  } else if (usage.balance?.error) balanceText = usage.balance.error;
  const sinceDate = u.since ? String(u.since).slice(0, 10) : '—';
  const unknownNote = Number(totals.unknownCalls) > 0
    ? `有 ${fmtCount(totals.unknownCalls)} 次调用未返回 token 明细。`
    : '';
  return `
    <section class="settings-section" id="sec-ai-usage">
      <div class="section-head">
        <h2>Key 使用情况</h2>
        <button type="button" class="link" data-action="refresh-ai-usage" ${loading ? 'disabled' : ''}>${loading ? '查询中…' : '刷新'}</button>
      </div>
      <div class="form-card">
        <div class="privacy-row"><span>Key 数量</span><span>${fmtCount(usage.keyCount)} 个${usage.hasKey ? ` · ${esc(providerLabel(usage.provider))}` : ''}</span></div>
        <div class="privacy-row"><span>当前余额（总可用）</span><span>${esc(balanceText)}</span></div>
        <div class="privacy-row"><span>模型</span><span>${esc(usage.model || '—')}</span></div>
        <div class="privacy-row"><span>本机累计用量</span><span>${fmtCount(totals.calls)} 次 · ${fmtCount(totals.totalTokens)} tokens</span></div>
        <div class="privacy-row"><span>本机今日用量（${esc(u.date || '')}）</span><span>${fmtCount(today.calls)} 次 · ${fmtCount(today.totalTokens)} tokens</span></div>
        <div class="privacy-row"><span>平台累计充值 / 已用 / 今日已用</span><span>需 DeepSeek 平台登录</span></div>
        <p class="muted-note">API Key 只能读取当前余额；平台累计充值与累计/今日消耗需要在 DeepSeek 平台登录后查看。本机用量从 ${esc(sinceDate)} 起记录，每次 AI 调用成功返回后自动累加。${esc(unknownNote)} 本机只统计作业助手发出的 AI 请求；同一 Key 被其他程序使用时，余额会下降，但不会计入本机用量。
          <a href="https://platform.deepseek.com/usage" target="_blank" rel="noopener">打开 DeepSeek 平台用量页</a>
        </p>
        ${errNote}
      </div>
    </section>`;
}

function adoptState(data) {
  if (!data || typeof data !== 'object') return;
  state.data = data;
  if (!state.cxTab) state.cxTab = data.config?.chaoxing?.demo ? 'demo' : 'real';
  const valid = new Set((data.works || []).filter(isTodo).map((w) => String(w.id)));
  let changed = false;
  for (const id of [...state.selected]) {
    if (!valid.has(String(id))) {
      state.selected.delete(id);
      changed = true;
    }
  }
  if (changed) saveSelected();
}

async function refreshState({ silent = false } = {}) {
  try {
    const data = await api('/api/state');
    adoptState(data);
    return data;
  } catch (err) {
    if (!silent) await handleError(err);
    return null;
  }
}

async function once(key, fn) {
  if (state.locks.has(key)) return undefined;
  state.locks.add(key);
  try { return await fn(); } finally { state.locks.delete(key); }
}

let toastTimer = null;
function toast(message, type = 'info', duration = 2800) {
  const root = $('#toast-root');
  if (!root) return;
  const ic = { success: 'checkCircle', error: 'alert', warn: 'alert', info: 'info' }[type] || 'info';
  root.innerHTML = `<div class="toast ${type}" role="status">${icon(ic, 17)}<div>${esc(message)}</div></div>`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { if (root) root.innerHTML = ''; }, duration);
}

async function handleError(err, { refresh = false } = {}) {
  const message = err?.message || '操作没有成功';
  const text = err?.hint ? `${message}。${err.hint}` : message;
  toast(text, 'error', 4400);
  if (refresh && (err?.status === 401 || ['NOT_LOGGED_IN', 'CX_SESSION_EXPIRED'].includes(err?.code))) {
    const data = await refreshState({ silent: true });
    if (data) {
      state.cxTab = null;
      render();
      ensurePolling();
    }
  }
}

/* ==========================================================================
   shell rendering
   ========================================================================== */

function topbarHTML() {
  const d = state.data;
  const logged = Boolean(d?.session?.loggedIn);
  const demo = Boolean(d?.config?.chaoxing?.demo);
  let cls = '';
  let label = '连接中';
  if (state.ready) {
    if (logged && demo) { cls = 'demo'; label = '演示模式'; }
    else if (logged) { cls = 'online'; label = '已连接'; }
    else label = '未连接';
  }
  return `
    <button type="button" class="brand" data-nav="home" aria-label="返回工作台">
      <span class="brand-mark">${LOGO_SVG}</span>
      <span>
        <span class="brand-name">作业助手</span>
        <span class="brand-sub">学习通 · 手机版</span>
      </span>
    </button>
    <button type="button" class="status-pill ${cls}" data-nav="me" aria-label="查看连接状态">${logged && cls === 'online' ? icon('wifi', 14) : '<span class="status-dot"></span>'}${esc(label)}</button>
  `;
}

function tabbarHTML() {
  const active = state.data?.run && ACTIVE_RUN.includes(state.data.run.status);
  return NAV_ITEMS.map((item) => {
    const isActive = state.view === item.id;
    return `
      <button type="button" class="tab ${isActive ? 'active' : ''}" data-nav="${item.id}" aria-current="${isActive ? 'page' : 'false'}">
        <span class="tab-icon">${icon(item.icon, 21)}</span>
        <span>${item.label}</span>
        ${item.id === 'run' ? `<span class="run-dot ${active ? 'show' : ''}" aria-hidden="true"></span>` : ''}
      </button>
    `;
  }).join('');
}

function renderTopbar() {
  const el = $('#topbar');
  if (el) el.innerHTML = topbarHTML();
}

function renderTabs() {
  const el = $('#tabbar');
  if (el) el.innerHTML = tabbarHTML();
}

function mainHTML() {
  let content = '';
  if (state.view === 'home') content = homeHTML();
  else if (state.view === 'works') content = worksHTML();
  else if (state.view === 'run') content = runHTML();
  else if (state.view === 'video') content = videoHTML();
  else if (state.view === 'key') content = keyHTML();
  else content = meHTML();
  return `<div class="view view-${state.view}">${content}</div>`;
}

function renderMainOnly() {
  const el = $('#main');
  if (el) el.innerHTML = mainHTML();
  afterRender();
}

function render() {
  renderTopbar();
  renderMainOnly();
  renderTabs();
}

function renderPreserveScroll() {
  const y = window.scrollY;
  render();
  window.scrollTo(0, y);
  requestAnimationFrame(() => window.scrollTo(0, y));
}

function afterRender() {
  if (state.view === 'run') {
    const logEl = $('#log-body');
    if (logEl) logEl.scrollTop = logEl.scrollHeight;
  }
}

function scrollToAnchor(id) {
  const el = document.getElementById(id);
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/* ==========================================================================
   home view
   ========================================================================== */

function homeHTML() {
  const d = state.data;
  const works = d.works || [];
  const cfg = d.config;
  const session = d.session;
  const run = d.run;
  const loggedIn = Boolean(session?.loggedIn);
  const modeDemo = Boolean(cfg?.chaoxing?.demo);
  const todoWorks = sortWorksByDue(works.filter(isTodo));
  const todoCount = todoWorks.length;
  const soonCount = works.filter(isSoon).length;
  const doneCount = works.filter(isCompleted).length;
  const selectedCount = state.selected.size;
  const activeRun = RUN_STATUS[run?.status] && ACTIVE_RUN.includes(run.status);
  const nearest = todoWorks[0];

  let desc;
  if (!loggedIn) desc = '连接学习通，或先进入演示模式，看看完整流程是怎么跑的。';
  else if (todoCount > 0) desc = `还有 ${todoCount} 项未完成${nearest ? `，最近一项${fmtLeft(nearest)}` : ''}。AI 先做，你来把关。`;
  else if (works.length > 0) desc = '待办都清完了，去学点自己真正想学的东西吧。';
  else desc = '还没有作业数据，刷新一下作业列表就能开始。';

  const primaryAction = !loggedIn ? 'go-me-cx' : selectedCount > 0 ? 'home-start' : 'go-works';
  const primaryLabel = !loggedIn ? '连接账号' : selectedCount > 0 ? `开始运行 (${selectedCount})` : '选择作业';
  const primaryIcon = !loggedIn ? 'link' : selectedCount > 0 ? 'play' : 'tasks';
  const secondary = !loggedIn
    ? `<button type="button" class="btn btn-ghost" data-action="login-demo">${icon('sparkles', 18)} 体验演示</button>`
    : `<button type="button" class="btn btn-ghost" data-nav="works">${icon('tasks', 18)} 全部作业</button>`;

  const showSetup = !run?.tasks?.length;
  const step1 = loggedIn;
  const step2 = selectedCount > 0;
  const step3 = Boolean(run?.tasks?.length);
  const stepsDone = [step1, step2, step3].filter(Boolean).length;

  let setupHTML = '';
  if (showSetup) {
    setupHTML = `
      <div class="setup-card">
        <div class="setup-head">
          <span class="setup-title">三步开始</span>
          <span class="setup-badge">${stepsDone}/3</span>
        </div>
        <div class="setup-step ${step1 ? 'done' : ''}">
          <span class="step-dot">${step1 ? icon('check', 12, 2.6) : '1'}</span>
          <span class="step-text">连接学习通或演示账号</span>
          ${!step1 ? `<button type="button" class="link step-action" data-action="go-me-cx">去连接</button>` : ''}
        </div>
        <div class="setup-step ${step2 ? 'done' : ''}">
          <span class="step-dot">${step2 ? icon('check', 12, 2.6) : '2'}</span>
          <span class="step-text">选择要处理的作业</span>
          ${step1 && !step2 && todoCount > 0 ? `<button type="button" class="link step-action" data-action="go-works">去选作业</button>` : ''}
        </div>
        <div class="setup-step ${step3 ? 'done' : ''}">
          <span class="step-dot">${step3 ? icon('check', 12, 2.6) : '3'}</span>
          <span class="step-text">开始第一次 AI 运行</span>
          ${step2 ? `<button type="button" class="link step-action" data-action="home-start">开始</button>` : ''}
        </div>
        <div class="setup-foot">
          <div class="setup-progress"><i style="width:${(stepsDone / 3) * 100}%"></i></div>
        </div>
      </div>
    `;
  }

  const aiHasKey = Boolean(cfg?.ai?.hasApiKey);
  const aiStatusValue = loggedIn && modeDemo
    ? '演示模式 · 内置示例解答'
    : aiHasKey
      ? `${providerLabel(cfg.ai.provider)} · ${cfg.ai.model}`
      : '尚未配置';
  const aiStatusNote = loggedIn && modeDemo
    ? '示例数据不调用外网 AI；真实账号使用你的 AI Key'
    : aiHasKey
      ? `API Key ${cfg.ai.apiKeyHint}，可到「我的」测试连接`
      : '填写 API Key 后即可解答真实作业';
  const aiIconCls = aiHasKey || (loggedIn && modeDemo) ? '' : 'amber';

  const cxCls = loggedIn ? 'green' : 'amber';
  const cxValue = loggedIn ? (modeDemo ? '演示账号已连接' : '真实账号已连接') : '尚未连接';
  const cxNote = loggedIn
    ? (modeDemo ? `${works.length} 项示例作业，可完整体验流程` : '课程与作业已同步到本机')
    : '登录后拉取课程与作业，或先体验演示模式';

  const nearestHTML = todoWorks.slice(0, 3).map((w) => {
    const accent = w.courseAccent || 'blue';
    return `
      <button type="button" class="mini-work accent-${esc(accent)}" data-action="open-work" data-id="${esc(w.id)}">
        <span class="mini-dot"></span>
        <span class="mini-main">
          <span class="mini-title">${esc(w.name)}</span>
          <span class="mini-meta"><span>${esc(w.courseName)}</span><span>·</span><span>${esc(kindMeta(w.kind).label)}</span></span>
        </span>
        <span class="mini-due ${dueClass(w) === 'over' ? 'due over' : ''}">${esc(fmtLeft(w))}</span>
      </button>
    `;
  }).join('');

  const accuracy = Number(cfg?.run?.targetAccuracy ?? 99);
  const accuracyTip = accuracy < 99
    ? `当前目标正确率为 ${accuracy}%：部分客观题会按比例调整，并在提交前暂停让你核对。`
    : cfg?.run?.highAccuracy
      ? '99% 档已开启高正确率：客观题独立作答 3 次并取多数结果。'
      : '99% 档当前为单次作答；可在「我的 → 运行策略」开启三票多数。';

  return `
    <section class="hero">
      <div class="hero-eyebrow">
        <span class="hero-date">${icon('calendar', 14)} ${esc(dateText())}</span>
        <span class="hero-mode">${modeDemo ? '演示数据' : '学习通账号'}</span>
      </div>
      <h1 class="hero-title">${greeting()}，<br><span>把作业安排明白。</span></h1>
      <p class="hero-desc">${esc(desc)}</p>
      <div class="hero-stats">
        <div class="hero-stat"><b>${todoCount}</b><span>未完成</span></div>
        <div class="hero-stat soon"><b>${soonCount}</b><span>24 小时内截止</span></div>
        <div class="hero-stat done"><b>${doneCount}</b><span>已完成</span></div>
      </div>
      <div class="hero-actions">
        <button type="button" class="btn btn-primary" data-action="${primaryAction}">${icon(primaryIcon, 18)} ${esc(primaryLabel)}</button>
        ${secondary}
      </div>
    </section>
    ${setupHTML}
    <section class="section">
      <div class="section-head">
        <h2>连接状态</h2>
        <span class="hint">${activeRun ? '队列正在运行' : '本机运行'}</span>
      </div>
      <div class="status-grid">
        <button type="button" class="status-card" data-action="go-me-ai">
          <span class="status-go">${icon('chevronRight', 16)}</span>
          <span class="status-icon ${aiIconCls}">${icon('sparkles', 19)}</span>
          <span class="status-title">AI 引擎</span>
          <span class="status-value">${esc(aiStatusValue)}</span>
          <span class="status-note">${esc(aiStatusNote)}</span>
        </button>
        <button type="button" class="status-card" data-action="go-me-cx">
          <span class="status-go">${icon('chevronRight', 16)}</span>
          <span class="status-icon ${cxCls}">${icon(loggedIn ? 'wifi' : 'link', 19)}</span>
          <span class="status-title">学习通</span>
          <span class="status-value">${esc(cxValue)}</span>
          <span class="status-note">${esc(cxNote)}</span>
        </button>
      </div>
    </section>
    <section class="section">
      <div class="section-head">
        <h2>最近截止</h2>
        <button type="button" class="link" data-action="go-works">查看全部 ${icon('chevronRight', 12)}</button>
      </div>
      ${nearestHTML ? `<div class="mini-list">${nearestHTML}</div>` : `
        <div class="empty" style="padding:24px 18px 22px">
          <p style="margin-bottom:14px">${loggedIn ? (works.length ? '目前没有未完成的作业。' : '还没有作业数据，刷新一下就能看到。') : '连接后会自动同步作业列表。'}</p>
          ${loggedIn
            ? `<button type="button" class="btn btn-soft btn-sm" data-action="refresh-works">${icon('refresh', 14)} ${state.refreshing ? '正在刷新…' : '刷新作业'}</button>`
            : `<button type="button" class="btn btn-soft btn-sm" data-action="login-demo">${icon('sparkles', 14)} 体验演示</button>`}
        </div>
      `}
    </section>
    <section class="section">
      <div class="note-card blue">
        ${icon('info', 16)}
        <span>${esc(accuracyTip)} 目标正确率为近似值，实际正确率取决于题目、模型与资料完整度。</span>
      </div>
    </section>
  `;
}

/* ==========================================================================
   works view
   ========================================================================== */

function buildWorkGroups(works) {
  const query = state.search.trim().toLowerCase();
  const groups = new Map();
  for (const w of works) {
    if (!matchesFilter(w, state.worksFilter)) continue;
    if (!matchesCategory(w, state.workCategory)) continue;
    if (query) {
      const haystack = `${w.name} ${w.courseName} ${w.status || ''} ${w.typeLabel || ''}`.toLowerCase();
      if (!haystack.includes(query)) continue;
    }
    const key = String(w.courseId || w.courseName || 'other');
    if (!groups.has(key)) {
      groups.set(key, { key, name: w.courseName || '未命名课程', accent: w.courseAccent || 'blue', works: [] });
    }
    groups.get(key).works.push(w);
  }
  return [...groups.values()];
}

function workRowHTML(w) {
  const selected = state.selected.has(String(w.id));
  const todo = isTodo(w);
  const left = fmtLeft(w);
  const dc = dueClass(w);
  const title = `${w.name} ${w.courseName || ''} ${w.status || ''}`.toLowerCase();
  const badges = [workTitleBadgeHtml(w)];
  if (w.changedCount) badges.push(`<span class="badge amber">改了 ${w.changedCount} 题</span>`);
  return `
    <div class="work-row ${isCompleted(w) ? 'completed' : ''}" data-work-row data-id="${esc(w.id)}" data-title="${esc(title)}">
      <button type="button" class="check ${selected ? 'checked' : ''}" data-action="toggle-work" data-id="${esc(w.id)}" aria-pressed="${selected}" aria-label="${selected ? '取消选择' : '选择'} ${esc(w.name)}" ${todo ? '' : 'disabled'}>${icon('check', 14, 2.6)}</button>
      <button type="button" class="work-main" data-action="open-work" data-id="${esc(w.id)}">
        <span class="work-title">${esc(w.name)}</span>
        <span class="badges">${badges.join('')}</span>
        <span class="work-meta">
          <span class="due ${dc}">${icon('clock', 12)} ${esc(left)}</span>
          ${Number.isFinite(Number(w.score)) ? `<span class="dot"></span><span>最高 ${esc(String(w.score))} 分${w.fullScore != null ? ` / 满分 ${esc(String(w.fullScore))}` : ''}</span>` : ''}
          <span class="dot"></span>
          <span>${w.questionCount ? `${w.questionCount} 题` : '题目待获取'}</span>
        </span>
      </button>
      <button type="button" class="work-open" data-action="open-work" data-id="${esc(w.id)}" aria-label="查看 ${esc(w.name)} 详情">${icon('chevronRight', 18)}</button>
    </div>
  `;
}

function worksHTML() {
  const d = state.data;
  const loggedIn = Boolean(d.session?.loggedIn);
  const works = d.works || [];
  const categoryWorks = works.filter((w) => matchesCategory(w, state.workCategory));
  const categoryCounts = {
    all: works.length,
    chapter: works.filter((w) => workCategory(w) === 'chapter').length,
    homework: works.filter((w) => workCategory(w) === 'homework').length,
    exam: works.filter((w) => workCategory(w) === 'exam').length,
  };
  const cfg = d.config;
  const counts = {
    all: categoryWorks.length,
    todo: categoryWorks.filter(isTodo).length,
    soon: categoryWorks.filter(isSoon).length,
    done: categoryWorks.filter(isCompleted).length,
  };
  const selectedCount = state.selected.size;
  const todoWorks = categoryWorks.filter(isTodo);
  const allTodoSelected = todoWorks.length > 0 && todoWorks.every((w) => state.selected.has(String(w.id)));
  const qscan = d.quizScan || { status: 'idle' };
  const scanningQuizzes = qscan.status === 'running';
  const canScanQuizzes = loggedIn && !cfg?.chaoxing?.demo;
  const scanBtn = canScanQuizzes
    ? `<button type="button" class="btn btn-soft btn-sm quiz-scan-btn ${scanningQuizzes ? 'spinning' : ''}" data-action="scan-chapter-quizzes" aria-label="扫描章节测验" ${scanningQuizzes ? 'disabled' : ''}>${scanningQuizzes ? '<span class="spinner"></span>' : icon('edit', 14)} <span>${scanningQuizzes ? '扫描中' : '章节测验'}</span></button>`
    : '';
  const scanBanner = scanningQuizzes ? `
    <div class="quiz-scan-banner">
      <span class="spinner"></span>
      <div>
        <b>正在扫描章节测验</b>
        <span>课程 ${qscan.coursesDone || 0}/${qscan.coursesTotal || 0} · 章节 ${qscan.chaptersDone || 0}/${qscan.chaptersTotal || 0} · 列表共 ${qscan.found || 0} 项${qscan.current ? ` · ${esc(String(qscan.current).slice(0, 16))}` : ''}</span>
      </div>
    </div>
  ` : '';
  const refreshBtn = `
    <button type="button" class="icon-btn ${state.refreshing ? 'spinning' : ''}" data-action="refresh-works" aria-label="刷新作业列表" ${!loggedIn || state.refreshing || scanningQuizzes ? 'disabled' : ''}>
      ${icon('refresh', 20)}
    </button>
  `;

  const head = `
    <div class="page-head">
      <div>
        <h1>作业</h1>
        <p class="sub">${!loggedIn ? '连接学习通后显示作业' : works.length ? `${counts.todo} 项未完成 · ${counts.done} 项已完成` : '暂无作业数据'}</p>
      </div>
      <div class="page-head-actions">${scanBtn}${refreshBtn}</div>
    </div>
    ${scanBanner}
  `;

  if (!loggedIn) {
    return `${head}
      <div class="empty">
        <div class="empty-icon">${icon('link', 26)}</div>
        <h3>先连接学习通</h3>
        <p>连接真实账号后会读取课程和作业；也可以先进入演示模式，用 7 项示例作业体验整套流程。</p>
        <div class="form-actions" style="max-width:320px;margin:0 auto">
          <button type="button" class="btn btn-primary" data-action="go-me-cx">${icon('link', 16)} 去连接</button>
          <button type="button" class="btn btn-soft" data-action="login-demo">${icon('sparkles', 16)} 体验演示</button>
        </div>
      </div>
    `;
  }

  if (!works.length) {
    return `${head}
      <div class="empty">
        <div class="empty-icon">${icon('inbox', 26)}</div>
        <h3>还没有作业</h3>
        <p>作业列表可能还没拉取，或者当前账号没有可见的作业。点右上角的刷新按钮再试一次。</p>
        <div class="form-actions" style="max-width:320px;margin:0 auto">
          <button type="button" class="btn btn-primary" data-action="refresh-works">${icon('refresh', 16)} ${state.refreshing ? '正在刷新…' : '刷新作业'}</button>
          ${canScanQuizzes ? `<button type="button" class="btn btn-soft" data-action="scan-chapter-quizzes">${icon('edit', 16)} 扫描章节测验</button>` : ''}
        </div>
      </div>
    `;
  }

  const groups = buildWorkGroups(works);
  const groupsHTML = groups.map((g) => {
    const collapsed = state.collapsedCourses.has(g.key);
    const groupTodo = g.works.filter(isTodo).length;
    return `
      <section class="course-card accent-${esc(g.accent)} ${collapsed ? 'collapsed' : ''}">
        <button type="button" class="course-head" data-action="toggle-course" data-course="${esc(g.key)}" aria-expanded="${collapsed ? 'false' : 'true'}">
          <span class="course-symbol">${icon('book', 16)}</span>
          <span class="course-name">${esc(g.name)}</span>
          <span class="course-count">${groupTodo ? `${groupTodo} 项未完成` : `${g.works.length} 项`}</span>
          <span class="course-chevron">${icon('chevronDown', 18)}</span>
        </button>
        <div class="course-body">${g.works.map(workRowHTML).join('')}</div>
      </section>
    `;
  }).join('');

  const filterBtn = (key, label) => `<button type="button" class="chip ${state.worksFilter === key ? 'active' : ''}" data-filter="${key}">${label}<span class="n">${counts[key]}</span></button>`;
  const categoryBtn = (key, label) => `<button type="button" class="chip ${state.workCategory === key ? 'active' : ''}" data-category="${key}">${label}<span class="n">${categoryCounts[key]}</span></button>`;

  return `
    ${head}
    <label class="searchbox">
      ${icon('search', 18)}
      <input type="search" data-search placeholder="搜索课程或作业" value="${esc(state.search)}" autocomplete="off" enterkeyhint="search" aria-label="搜索课程或作业">
      <button type="button" class="search-clear ${state.search ? '' : 'hidden'}" data-action="clear-search" aria-label="清空搜索">${icon('x', 14)}</button>
    </label>
    <div class="filter-chips category-chips" role="tablist" aria-label="按类型筛选">
      ${categoryBtn('all', '全部类型')}
      ${categoryBtn('chapter', '章节测验')}
      ${categoryBtn('homework', '作业')}
      ${categoryBtn('exam', '考试')}
    </div>
    <div class="filter-chips" role="tablist" aria-label="筛选作业状态">
      ${filterBtn('all', '全部')}
      ${filterBtn('todo', '未完成')}
      ${filterBtn('soon', '即将截止')}
      ${filterBtn('done', '已完成')}
    </div>
    <div class="bulk-row">
      <span>${groups.length ? `显示 ${groups.reduce((n, g) => n + g.works.length, 0)} 项` : '没有匹配的作业'} · 已选 ${selectedCount} 项</span>
      <span class="bulk-actions">
        ${todoWorks.length ? `<button type="button" class="link" data-action="select-all">${allTodoSelected ? '取消全选' : '全选未完成'}</button>` : ''}
        ${selectedCount ? `<button type="button" class="link" data-action="clear-selection">清空已选</button>` : ''}
      </span>
    </div>
    ${groupsHTML}
    <div id="filter-empty" class="empty ${groups.length ? 'hidden' : ''}">
      <div class="empty-icon">${icon('search', 26)}</div>
      <h3>没有符合条件的作业</h3>
      <p>换一个关键词，或者把筛选切回「全部」。</p>
      <button type="button" class="btn btn-soft btn-sm" data-action="clear-filters">清除筛选</button>
    </div>
    ${selectedCount ? `
      <div class="run-bar-spacer"></div>
      <div class="run-bar">
        <div class="run-count"><b>已选 ${selectedCount} 项</b>目标正确率 ${Number(cfg?.run?.targetAccuracy ?? 99)}%</div>
        <button type="button" class="btn btn-primary" data-action="run-selected">${icon('play', 17)} 开始运行</button>
      </div>
    ` : ''}
  `;
}

function filterWorksDom() {
  const q = state.search.trim().toLowerCase();
  let visibleTotal = 0;
  $$('.course-card').forEach((card) => {
    const rows = $$('[data-work-row]', card);
    let visibleInCard = 0;
    rows.forEach((row) => {
      const show = !q || (row.dataset.title || '').includes(q);
      row.hidden = !show;
      if (show) visibleInCard++;
    });
    if (q) card.classList.remove('collapsed');
    card.classList.toggle('hidden', visibleInCard === 0);
    visibleTotal += visibleInCard;
  });
  const empty = $('#filter-empty');
  if (empty) empty.classList.toggle('hidden', visibleTotal > 0);
  const clearBtn = $('.search-clear');
  if (clearBtn) clearBtn.classList.toggle('hidden', !state.search);
}

/* ==========================================================================
   run view
   ========================================================================== */

function currentTaskOfRun(run) {
  if (!run) return null;
  if (['running', 'awaiting'].includes(run.status)) {
    return run.tasks.find((t) => ['running', 'awaiting'].includes(t.status)) || null;
  }
  if (run.status === 'paused') {
    return run.tasks.find((t) => !TERMINAL_TASK.includes(t.status)) || null;
  }
  return null;
}

function stepperHTML(run, task) {
  const idx = stageIndex(task);
  if (idx < 0) return '';
  const labels = ['取题', '解答', '核对', '填答', run.settings?.autoSubmit ? '提交' : '保存'];
  return `
    <div class="stepper">
      ${labels.map((label, i) => {
        const done = i < idx || idx >= labels.length;
        const active = i === idx;
        const cls = done ? 'done' : active ? 'active' : 'todo';
        return `
          <div class="step ${cls}">
            <div class="step-node">${done ? icon('check', 12, 2.6) : i + 1}</div>
            <div class="step-label">${label}</div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

function currentCardHTML(run) {
  const task = currentTaskOfRun(run);
  if (!task) return '';
  const idx = stageIndex(task);
  if (idx < 0) return '';
  const pos = run.tasks.indexOf(task) + 1;
  return `
    <div class="current-card">
      <div class="card-label">当前作业 · 第 ${pos}/${run.tasks.length} 项</div>
      <div class="current-name">${esc(task.name)}</div>
      <div class="current-course">${esc(task.courseName)} · ${esc(kindMeta(task.kind).label)}${task.questionCount ? ` · ${task.questionCount} 题` : ''}</div>
      ${stepperHTML(run, task)}
      <div class="current-stage"><span class="pulse-mini"></span>${esc(stageCaption(run, task))}</div>
    </div>
  `;
}

function taskSubText(run, task) {
  if (task.answers?.length && ['saved', 'done', 'awaiting'].includes(task.status)) {
    const bits = [`${task.answers.length} 题已解答`];
    if (task.changedCount) bits.push(`调整 ${task.changedCount} 题`);
    if (task.votes > 1) bits.push(`${task.votes} 次作答`);
    return bits.join(' · ');
  }
  if (task.status === 'running') return stageCaption(run, task);
  if (task.status === 'awaiting') return '等待你确认后继续';
  if (task.status === 'saved') return '答案已保存，等待确认提交';
  if (task.status === 'failed') return task.error || '执行失败';
  if (task.status === 'skipped') return task.skipReason || '已跳过';
  if (task.status === 'done') return `已提交${task.changedCount ? ` · 调整 ${task.changedCount} 题` : ''}`;
  return '排队等待';
}

function taskItemHTML(run, task) {
  const meta = TASK_META[task.status] || TASK_META.queued;
  const sub = taskSubText(run, task);
  const isErr = task.status === 'failed' || (task.status === 'saved' && task.error);
  return `
    <button type="button" class="task-item" data-action="open-task" data-id="${esc(task.id)}">
      <span class="task-state ${meta.cls}">${icon(meta.icon, 17)}</span>
      <span class="task-main">
        <span class="task-name">${esc(task.name)}</span>
        <span class="task-sub">${esc(task.courseName)}${task.changedCount ? ` · 调整 ${task.changedCount} 题` : ''}${isErr ? ` · <span class="err">${esc(sub)}</span>` : ` · ${esc(sub)}`}</span>
      </span>
      <span class="task-right">
        <span class="task-status-text ${meta.cls}">${meta.label}</span>
        ${icon('chevronRight', 16)}
      </span>
    </button>
  `;
}

function runHTML() {
  const d = state.data;
  const run = d.run;
  if (!run || run.status === 'idle' || !run.tasks?.length) {
    const loggedIn = Boolean(d.session?.loggedIn);
    return `
      <div class="page-head">
        <div>
          <h1>运行</h1>
          <p class="sub">实时进度、确认与日志</p>
        </div>
      </div>
      <div class="empty">
        <div class="empty-icon">${icon('terminal', 27)}</div>
        <h3>还没有运行记录</h3>
        <p>选几项作业开始运行，这里会显示每一步进度、实时日志，以及需要你确认的内容。</p>
        ${loggedIn
          ? `<button type="button" class="btn btn-primary" data-action="go-works">${icon('tasks', 16)} 去选择作业</button>`
          : `<button type="button" class="btn btn-primary" data-action="go-me-cx">${icon('link', 16)} 先连接账号</button>`}
      </div>
      <section class="section">
        <div class="note-card blue">${icon('info', 16)}<span>运行采用串行队列：同一时间只处理一项作业，方便你逐项核对，也减少对学习通的请求频率。</span></div>
      </section>
    `;
  }

  const stats = run.stats || {};
  const status = RUN_STATUS[run.status] || { label: run.status, cls: '' };
  const settings = run.settings || d.config.run;
  const isFinal = ['done', 'stopped'].includes(run.status);
  const progress = Math.min(100, Math.max(0, Number(stats.progress) || 0));
  const awaiting = run.status === 'awaiting' ? run.awaiting : null;
  const activeTask = currentTaskOfRun(run);
  const logLines = (run.logs || []).map((l) => `
    <div class="log-line"><span class="log-time">${esc(l.t)}</span><span class="log-msg ${esc(l.level || 'info')}">${esc(l.msg)}</span></div>
  `).join('');

  let controls = '';
  if (run.status === 'running') {
    controls = `
      <button type="button" class="btn btn-ghost" data-action="run-pause">${icon('pause', 16)} 暂停</button>
      <button type="button" class="btn btn-danger" data-action="run-stop">${icon('stop', 15)} 停止</button>
    `;
  } else if (run.status === 'paused') {
    controls = `
      <button type="button" class="btn btn-primary" data-action="run-resume">${icon('play', 16)} 继续</button>
      <button type="button" class="btn btn-danger" data-action="run-stop">${icon('stop', 15)} 停止</button>
    `;
  } else if (run.status === 'awaiting') {
    controls = `
      <button type="button" class="btn btn-primary" data-action="open-await">${icon('alert', 16)} 查看确认</button>
      <button type="button" class="btn btn-danger" data-action="run-stop">${icon('stop', 15)} 停止</button>
    `;
  } else {
    controls = `
      <button type="button" class="btn btn-soft" data-action="go-works">${icon('tasks', 16)} 再选作业</button>
      <button type="button" class="btn btn-ghost" data-action="clear-run-confirm">${icon('trash', 15)} 清除记录</button>
    `;
  }

  let awaitingHTML = '';
  if (awaiting) {
    const isAcc = awaiting.kind === 'accuracy';
    awaitingHTML = `
      <div class="await-card">
        <div class="await-top">
          <div class="await-icon">${icon('alert', 18)}</div>
          <div>
            <p class="await-title">${isAcc ? '答案已按目标正确率调整' : '主观题需要你确认'}</p>
            <p class="await-text">${esc(awaiting.message || '请核对后再继续。')}<br>${esc(awaiting.taskName || '')}</p>
          </div>
        </div>
        <button type="button" class="btn btn-primary" data-action="open-await">${icon('edit', 16)} 查看并确认</button>
      </div>
    `;
  }

  let savedNote = '';
  if (isFinal && stats.saved > 0) {
    savedNote = `
      <div class="note-card">
        ${icon('flag', 16)}
        <span>有 ${stats.saved} 项作答已保存但还没有提交。点开「待提交」的作业，核对答案后确认提交。</span>
      </div>
    `;
  }

  const tasks = (run.tasks || []).map((t) => taskItemHTML(run, t)).join('');

  return `
    <div class="page-head">
      <div>
        <h1>运行</h1>
        <p class="sub">${run.engine === 'demo' ? '演示任务' : '学习通任务'} · 目标正确率 ${Number(settings.targetAccuracy)}%</p>
      </div>
    </div>
    <section class="run-hero">
      <div class="run-top">
        <span class="run-status ${status.cls}"><span class="dot"></span>${status.label}</span>
        <span class="run-elapsed">${esc(elapsedOf(run))}</span>
      </div>
      <div class="run-progress-row">
        <div class="run-percent">${progress}<small>%</small></div>
        <div class="run-progress-label">
          ${run.engine === 'demo' ? '演示队列 · 串行执行' : '学习通队列 · 串行执行'}<br>
          ${stats.done || 0}/${stats.total || run.tasks.length} 项已提交${run.engine === 'demo' ? ' · 不访问真实学习通' : ''}
        </div>
      </div>
      <div class="progress-track"><div class="progress-fill ${isFinal || run.status === 'paused' ? 'done' : ''}" style="width:${progress}%"></div></div>
      <div class="run-stats">
        <div class="run-stat done"><b>${stats.done || 0}</b><span>已提交</span></div>
        <div class="run-stat saved"><b>${stats.saved || 0}</b><span>待提交</span></div>
        <div class="run-stat failed"><b>${stats.failed || 0}</b><span>失败</span></div>
        <div class="run-stat skipped"><b>${stats.skipped || 0}</b><span>跳过</span></div>
      </div>
      <div class="run-controls">${controls}</div>
      ${!isFinal ? `<div class="run-subnote">${run.status === 'paused' ? '已暂停：不会继续取题、填答或提交，可以随时继续。' : run.status === 'awaiting' ? '队列停在这里，处理确认后才会继续。' : '运行在本机进行；离开这个页面也不会影响队列。'}</div>` : ''}
    </section>
    ${awaitingHTML}
    ${currentCardHTML(run)}
    ${savedNote}
    <section class="section">
      <div class="section-head">
        <h2>作业进度</h2>
        <span class="hint">${run.tasks.length} 项 · 点击查看答案</span>
      </div>
      <div class="task-list">${tasks}</div>
    </section>
    <section class="section">
      <div class="log-card">
        <div class="log-head">
          <span class="log-title">${icon('terminal', 16)} 实时日志 <span class="log-count">${(run.logs || []).length} 条</span></span>
          <span class="hint">${isFinal ? '运行已结束' : '实时更新'}</span>
        </div>
        ${logLines ? `<div class="log-body" id="log-body">${logLines}</div>` : '<div class="log-empty">暂无日志</div>'}
      </div>
    </section>
  `;
}

/* ==========================================================================
   video helper view
   ========================================================================== */

function fmtVideoTime(seconds) {
  const n = Math.max(0, Math.round(Number(seconds) || 0));
  const h = Math.floor(n / 3600);
  const m = Math.floor((n % 3600) / 60);
  const sec = n % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}

function videoHTML() {
  const scriptUrl = `${location.origin}/userscripts/cx-video-stealth.user.js`;
  const appVersion = state.data?.version || '1.7.7';
  const videos = Array.isArray(state.data?.videos) ? state.data.videos : [];
  const scanningVideos = (state.data?.quizScan?.status || 'idle') === 'running';
  const videoRun = state.data?.videoRun || { status: 'idle' };
  const videoBusy = videoRun.status === 'running';
  const autoCount = videos.filter((v) => v.isPassed !== true).length;
  const currentVideoPct = Math.min(100, Math.max(0, Number(videoRun.durationSec) > 0 ? (Number(videoRun.progressSec) || 0) / Number(videoRun.durationSec) * 100 : 0));
  if (videoBusy) startVideoRunPolling();
  const videoGroups = new Map();
  for (const v of videos) {
    const key = String(v.courseId || v.courseName || 'other');
    if (!videoGroups.has(key)) videoGroups.set(key, { key, name: v.courseName || '未命名课程', accent: v.courseAccent || 'blue', videos: [] });
    videoGroups.get(key).videos.push(v);
  }
  const videoRows = [...videoGroups.values()].map((g) => `
    <section class="course-card accent-${esc(g.accent)}">
      <div class="course-head video-course-head">
        <span class="course-symbol">${icon('play', 16)}</span>
        <span class="course-name">${esc(g.name)}</span>
        <span class="course-count">${g.videos.length} 节</span>
      </div>
      <div class="course-body">
        ${g.videos.map((v) => {
          const done = v.isPassed === true;
          const runningThis = videoBusy && String(videoRun.videoId) === String(v.id);
          const shownProgress = runningThis ? (Number(videoRun.progressSec) || 0) : (Number(v.progressSec) || 0);
          const shownDuration = runningThis ? (Number(videoRun.durationSec) || Number(v.durationSec) || 0) : (Number(v.durationSec) || 0);
          const pct = shownDuration > 0 ? Math.max(0, Math.min(100, Math.round((shownProgress / shownDuration) * 100))) : null;
          const badge = done ? '<span class="badge green">已完成</span>' : `<span class="badge ${pct !== null ? 'amber' : 'gray'}">${pct !== null ? `${pct}%` : '未完成'}</span>`;
          const dur = Number(v.durationSec) > 0 ? ` · ${fmtVideoTime(v.durationSec)}` : '';
          const autoLabel = done ? '已完成' : runningThis ? '播放中' : '自动完成';
          return `<div class="video-task-row">
            <a class="video-task-link" href="${esc(v.studyUrl || '#')}" target="_blank" rel="noopener">
              <span class="video-task-icon">${icon('play', 16)}</span>
              <span class="video-task-main"><span class="video-task-title">${esc(v.name || '视频')}</span><span class="video-task-meta">${esc(v.chapterTitle || '')}${dur}</span>${runningThis ? `<span class="progress-track video-task-progress" aria-label="当前视频进度"><span class="progress-fill" style="width:${Number(pct) || 0}%"></span></span>` : ''}</span>
              ${badge}<span class="video-task-arrow">${icon('chevronRight', 18)}</span>
            </a>
            <button type="button" class="btn btn-soft btn-sm video-auto-btn" data-action="play-video" data-id="${esc(v.id)}" ${done || videoBusy ? 'disabled' : ''}>${autoLabel}</button>
          </div>`;
        }).join('')}
      </div>
    </section>`).join('');
  const videoListSection = `
    <section class="section">
      <div class="section-head">
        <h2>视频任务</h2>
        <span class="hint">${videos.length ? `${videos.length} 节` : '还没有数据'}</span>
      </div>
      <div class="video-list-actions">
        <button type="button" class="btn btn-primary btn-sm" data-action="play-all-videos" ${videoBusy || autoCount === 0 ? 'disabled' : ''}>${icon('play', 14)} ${videoBusy ? '自动播放中…' : `自动完成未完成（${autoCount}）`}</button>
        <button type="button" class="btn btn-soft btn-sm" data-action="scan-chapter-quizzes" ${scanningVideos ? 'disabled' : ''}>${icon('refresh', 14)} ${scanningVideos ? '扫描中…' : '刷新视频'}</button>
      </div>
      <div class="note-card amber">手机浏览器直接打开视频不会被学习通记录。点每节视频的「自动完成」，由软件后台用桌面模式播放，完成后会向学习通核对任务点。</div>
      ${videoRun.status === 'running' ? `<div class="video-run-banner"><span class="spinner"></span><div class="video-run-body"><b>正在自动完成：${esc(videoRun.name || '')}</b><span>第 ${Number(videoRun.index) || 1}/${Number(videoRun.total) || 1} 节 · 成功 ${Number(videoRun.completedCount) || 0} · 失败 ${Number(videoRun.failedCount) || 0}</span><div class="video-current-progress"><div class="video-current-progress-head"><span>本节视频进度</span><b>${Math.round(currentVideoPct)}%</b></div><div class="progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(currentVideoPct)}"><div class="progress-fill" style="width:${currentVideoPct.toFixed(1)}%"></div></div><div class="video-current-progress-time">${fmtVideoTime(videoRun.progressSec || 0)} / ${fmtVideoTime(videoRun.durationSec || 0)} · ${esc(videoRun.message || '')}</div></div></div><button type="button" class="btn btn-ghost btn-sm" data-action="stop-video">停止</button></div>` : ''}
      ${videos.length ? `<div class="video-task-list">${videoRows}</div>` : `<div class="empty" style="padding:22px 18px 20px"><h3>还没有视频任务</h3><p>点「刷新视频」扫描后，会按课程列出所有章节视频；点一下直接进入观看。</p></div>`}
    </section>`;
  return `
    <div class="page-head">
      <div>
        <h1>视频</h1>
        <p class="sub">官方 1x · 自动播完 · 自动答弹题</p>
      </div>
      <a class="icon-btn" href="${esc(scriptUrl)}" target="_blank" rel="noopener" aria-label="打开脚本安装页">${icon('download', 20)}</a>
    </div>
    ${videoListSection}
    <section class="video-hero">
      <div class="video-hero-top">
        <span class="video-kicker">VIDEO HELPER</span>
        <span class="video-version">脚本 v3.0.1</span>
      </div>
      <h2>学习通自己的播放器，<br><span>自动走完。</span></h2>
      <p>不接管播放时间、不改倍速，视频按官方 1x 正常上报；页面被暂停会自动续上。弹出视频题时自动读题、让本机 AI 选答案、提交并点击「继续学习」。</p>
      <div class="video-points">
        <span class="video-point">${icon('shield', 13)} 官方进度</span>
        <span class="video-point">${icon('play', 13)} 自动续播</span>
        <span class="video-point">${icon('edit', 13)} 弹题 AI 作答</span>
        <span class="video-point">${icon('clock', 13)} 自动下一节</span>
      </div>
    </section>

    <section class="section">
      <div class="section-head">
        <h2>更新脚本</h2>
        <span class="hint">旧版需换成 v3.0.1</span>
      </div>
      <div class="form-card">
        <div class="install-steps">
          <div class="install-step">
            <span class="n">1</span>
            <div><b>用 X浏览器打开</b><p>在 X浏览器里打开学习通视频页。它自带脚本管理器；用 Tampermonkey 的浏览器同样可以。</p></div>
          </div>
          <div class="install-step">
            <span class="n">2</span>
            <div><b>安装或更新脚本</b><p>点下面「安装 / 更新脚本」，用 X浏览器打开弹出的脚本地址，点「安装 / 更新」。旧版 v2.x 会接管播放器，必须先换成 v3.0.1。</p></div>
          </div>
          <div class="install-step">
            <span class="n">3</span>
            <div><b>打开课程视频</b><p>如果浏览器没有自动开始，点一下视频的播放按钮。脚本会自动播放、自动续播，并处理视频弹题。</p></div>
          </div>
          <div class="install-step">
            <span class="n">4</span>
            <div><b>保持页面开着</b><p>进度按学习通官方 1x 时长走，一节课仍要占用它自己的时长。结束后自动点下一节；人脸/拍照/滑块验证出现时会停下等你处理。</p></div>
          </div>
        </div>
        <div class="form-actions video-actions">
          <a class="btn btn-primary" href="${esc(scriptUrl)}" target="_blank" rel="noopener">${icon('download', 16)} 安装 / 更新脚本</a>
          <button type="button" class="btn btn-soft" data-action="copy-video-script-url">${icon('copy', 16)} 复制脚本地址</button>
        </div>
        <p class="muted-note">脚本地址：<code>${esc(scriptUrl)}</code>。脚本调用本机作业助手的 AI 接口来答弹题，所以作业助手服务要保持运行。</p>
      </div>
    </section>

    <section class="section">
      <div class="section-head">
        <h2>它会自动做什么</h2>
        <span class="hint">全程按官方进度</span>
      </div>
      <div class="video-modes">
        <div class="mode-card">
          <span class="mode-label green">进度</span>
          <h3>官方 1x 自动播放</h3>
          <p>不修改视频的当前时间和倍速，进度由学习通自己的播放器正常上报，任务点能正常记录。真实时长仍照走，不再提供不记进度的 1.5x / 2x。</p>
        </div>
        <div class="mode-card">
          <span class="mode-label amber">弹题</span>
          <h3>自动读题并作答</h3>
          <p>识别视频里的单选、多选、判断题，把题干和选项交给本机 AI；自动勾选、提交，答对后点「继续学习」并恢复播放。答错会带错题记录重试。</p>
        </div>
        <div class="mode-card">
          <span class="mode-label blue">续播</span>
          <h3>自动续播与下一节</h3>
          <p>播放被暂停时自动续上；视频结束后自动点下一节。遇到照片/人脸/滑块验证或页面改版时停下，不会乱点。</p>
        </div>
      </div>
    </section>

    <section class="section">
      <div class="note-card">
        ${icon('alert', 16)}
        <span><b>关于加速</b>：学习通按真实经过时间记视频进度；实测全时长补报会返回未完成，这门课的官方倍速也已关闭。脚本只做“自动按 1x 走完 + 自动答弹题”，不再用虚拟时钟伪造进度。</span>
      </div>
    </section>

    <section class="section">
      <div class="section-head">
        <h2>脚本测试</h2>
        <span class="hint">本机仿真视频页</span>
      </div>
      <div class="video-checks">
        <div class="check-item"><b>不接管播放器</b><span>不覆盖 currentTime / playbackRate，进度走官方上报</span></div>
        <div class="check-item"><b>弹题自动作答</b><span>测试题自动选 ABD、提交判定正确，并点「继续学习」</span></div>
        <div class="check-item"><b>本机 AI 通路</b><span>X浏览器 GM 接口调用本机服务，真实返回答案</span></div>
      </div>
      <p class="muted-note">脚本版本 v3.0.1 / 软件 v${esc(appVersion)}。弹题题库与页面结构可能更新，遇到新题型时脚本会停在题目上等待下一次更新。</p>
    </section>
  `;
}

/* ==========================================================================
   me view
   ========================================================================== */

function aiDraftFromForm(form) {
  if (!form) return null;
  return {
    provider: form.elements.provider?.value || 'deepseek',
    baseUrl: form.elements.baseUrl?.value.trim() || '',
    model: form.elements.model?.value.trim() || '',
    apiKey: form.elements.apiKey?.value || '',
  };
}

function loginDraftFromForm(form) {
  if (!form) return null;
  return {
    username: form.elements.username?.value || '',
    password: form.elements.password?.value || '',
  };
}

function keyHTML() {
  const usage = state.aiUsage;
  const loading = state.aiUsageLoading;
  const err = state.aiUsageError;
  if (!usage) {
    if (!loading && !state.aiUsageTried) scheduleAIUsageLoad();
    return `
      <div class="page-head" id="key-page">
        <div>
          <h1>任务用量</h1>
          <p class="sub">刷视频 · 考试作业</p>
        </div>
        <button type="button" class="btn btn-soft btn-sm" data-action="refresh-ai-usage" ${loading ? 'disabled' : ''}>${icon('refresh', 14)} ${loading ? '查询中…' : '刷新'}</button>
      </div>
      <section class="section">
        <div class="form-card">
          <p class="muted-note">${loading ? '正在查询任务用量…' : '正在准备任务用量…'}</p>
          ${err ? `<p class="muted-note" style="color:var(--danger)">${esc(err)}</p>` : ''}
        </div>
      </section>`;
  }
  const u = usage.usage || {};
  const totals = u.totals || {};
  const today = u.today || {};
  const cat = (scope, kind) => (scope?.categories && scope.categories[kind]) || {};
  const videoAll = cat(totals, 'video');
  const videoToday = cat(today, 'video');
  const workAll = cat(totals, 'work');
  const workToday = cat(today, 'work');
  const sinceDate = u.since ? String(u.since).slice(0, 10) : '—';
  let balanceText = '未配置';
  if (usage.balance?.supported) {
    if (usage.balance.error) balanceText = usage.balance.error;
    else {
      const cur = usage.balance.currency === 'CNY' ? '¥' : `${usage.balance.currency || ''} `;
      balanceText = `${cur}${Number(usage.balance.total || 0).toFixed(2)}`;
    }
  } else if (usage.balance?.error) balanceText = usage.balance.error;
  const categoryHTML = (title, iconName, all, day, desc) => `
    <section class="section key-task-section">
      <div class="section-head">
        <h2>${icon(iconName, 18)} ${title}</h2>
        <span class="hint">估算金额</span>
      </div>
      <div class="key-stat-grid">
        <div class="key-stat">
          <span>累计金额</span>
          <b>${fmtCny(all.costCny)}</b>
          <em>${fmtCount(all.calls)} 次 · ${fmtCount(all.totalTokens)} tokens</em>
        </div>
        <div class="key-stat">
          <span>今日金额</span>
          <b>${fmtCny(day.costCny)}</b>
          <em>${fmtCount(day.calls)} 次 · ${fmtCount(day.totalTokens)} tokens</em>
        </div>
      </div>
      <p class="muted-note">${desc}${Number(all.unpricedCalls) > 0 ? ` 有 ${fmtCount(all.unpricedCalls)} 次调用未计价。` : ''}</p>
    </section>`;
  return `
    <div class="page-head" id="key-page">
      <div>
        <h1>任务用量</h1>
        <p class="sub">刷视频 · 考试作业</p>
      </div>
      <button type="button" class="btn btn-soft btn-sm" data-action="refresh-ai-usage" ${loading ? 'disabled' : ''}>${icon('refresh', 14)} ${loading ? '查询中…' : '刷新'}</button>
    </div>
    ${categoryHTML('刷视频', 'video', videoAll, videoToday, '只有视频弹题答题会调用 AI；自动播放本身不调用 AI。')}
    ${categoryHTML('考试 / 作业', 'tasks', workAll, workToday, '章节测验、作业、考试作答时调用 AI。')}
    <section class="section">
      <div class="note-card blue">${icon('info', 16)}<span>这里只统计作业助手为刷视频和考试作业发出的 AI 调用；AI 连通测试、其他程序和账户其他使用不计入。金额按 DeepSeek 当前官方价目估算，已按调用时的工作日空闲/高峰时段和缓存命中情况计价（法定节假日例外未单独处理）；实际扣费以平台账单为准。记录从 ${esc(sinceDate)} 起，之前的历史没有记录。</span></div>
    </section>
    <section class="section">
      <div class="section-head">
        <h2>Key 余额</h2>
        <span class="hint">账户级</span>
      </div>
      <div class="form-card">
        <div class="privacy-row"><span>当前总可用余额</span><span>${esc(balanceText)}</span></div>
        <p class="muted-note">余额不计入上面的任务用量。平台累计充值和累计/今日消耗需要 DeepSeek 平台登录态。</p>
        <a class="btn btn-soft btn-block" href="https://platform.deepseek.com/usage" target="_blank" rel="noopener">${icon('link', 15)} 打开 DeepSeek 平台用量页</a>
      </div>
    </section>
    ${err ? `<section class="section"><p class="muted-note" style="color:var(--danger)">${esc(err)}</p></section>` : ''}
  `;
}

function meHTML() {
  const d = state.data;
  const cfg = d.config;
  const session = d.session;
  const works = d.works || [];
  const run = d.run;
  const loggedIn = Boolean(session.loggedIn);
  const aiSaved = Boolean(cfg.ai.hasApiKey);
  const aiDraft = state.drafts.ai || {
    provider: cfg.ai.provider,
    baseUrl: cfg.ai.baseUrl,
    model: cfg.ai.model,
    apiKey: '',
  };
  const providerOptions = Object.entries(PROVIDERS).map(([key, val]) => `<option value="${key}" ${aiDraft.provider === key ? 'selected' : ''}>${esc(val.label)}</option>`).join('');
  const testResultHTML = state.aiTest
    ? `<div class="test-result ${state.aiTest.ok ? 'ok' : 'bad'}">${icon(state.aiTest.ok ? 'checkCircle' : 'alert', 14)} ${esc(state.aiTest.text)}</div>`
    : '';

  const tab = state.cxTab || (cfg.chaoxing.demo ? 'demo' : 'real');
  const demoConnected = Boolean(session.demoLoggedIn && cfg.chaoxing.demo && loggedIn);
  const realConnected = Boolean(session.realLoggedIn && !cfg.chaoxing.demo && loggedIn);
  const loginDraft = state.drafts.login || { username: '', password: '' };
  const savedAccountHint = cfg.chaoxing.hasUsername ? `已保存 ${cfg.chaoxing.usernameHint || '账号'}，留空沿用` : '手机号 / 学号 / 超星号';
  const keyPlaceholder = aiSaved ? `已保存 ${cfg.ai.apiKeyHint}，输入新 Key 可更换` : 'sk-...（DeepSeek 或兼容接口的 Key）';

  let cxPanel = '';
  if (tab === 'demo') {
    cxPanel = `
      <div class="cx-panel">
        ${demoConnected ? `
          <div class="connected-box">
            <span class="c-icon">${icon('sparkles', 17)}</span>
            <div>
              <div class="c-title">演示账号已连接</div>
              <div class="c-sub">${works.length} 项示例作业 · 内置示例解答</div>
            </div>
            <button type="button" class="link" data-action="logout-confirm">退出</button>
          </div>
        ` : `
          <p class="sheet-message" style="margin-bottom:12px">演示模式提供 7 项示例作业、内置答案和完整运行流程，适合先体验界面与交互。</p>
          <button type="button" class="btn btn-primary btn-block" data-action="login-demo">${icon('sparkles', 17)} 进入演示模式</button>
        `}
        <p class="muted-note">演示模式不会访问学习通，也不会调用外网 AI；所有提交和评分都只在本机模拟。</p>
      </div>
    `;
  } else {
    cxPanel = `
      <div class="cx-panel">
        ${realConnected ? `
          <div class="connected-box">
            <span class="c-icon">${icon('wifi', 17)}</span>
            <div>
              <div class="c-title">学习通真实账号已连接</div>
              <div class="c-sub">登录态已保存 · ${works.length} 项作业缓存</div>
            </div>
            <button type="button" class="link" data-action="logout-confirm">退出</button>
          </div>
        ` : ''}
        <form id="cx-login-form" data-form="login" autocomplete="off" novalidate>
          <div class="field">
            <div class="field-label"><span>学习通账号</span></div>
            <input class="input" name="username" value="${esc(loginDraft.username)}" placeholder="${esc(savedAccountHint)}" inputmode="text" autocomplete="username" autocapitalize="off" spellcheck="false">
          </div>
          <div class="field">
            <div class="field-label"><span>学习通密码</span>${cfg.chaoxing.hasPassword ? '<span class="muted">已保存</span>' : ''}</div>
            <div class="input-wrap">
              <input class="input" id="cx-password" name="password" type="password" value="${esc(loginDraft.password)}" placeholder="${cfg.chaoxing.hasPassword ? '已保存，输入新密码可更换' : '学习通密码'}" autocomplete="current-password">
              <button type="button" class="input-reveal" data-action="toggle-secret" data-target="cx-password" aria-label="显示或隐藏密码">${icon('eye', 17)}</button>
            </div>
          </div>
          <div class="form-actions">
            <button type="submit" class="btn btn-primary btn-block">${icon('link', 16)} ${realConnected ? '重新登录并刷新作业' : '登录学习通'}</button>
          </div>
        </form>
        <p class="muted-note">登录后会按课程拉取作业列表。遇到滑块、短信验证或二次验证时，先在手机浏览器完成验证，再回来重试。学习通页面结构变化时，读取或提交可能失败，详情页会给出具体提示。</p>
      </div>
    `;
  }

  const acc = Number(cfg.run.targetAccuracy ?? 99);
  const accuracyOptions = [99, 90, 80, 60, 30].map((v) => `
    <button type="button" class="${acc === v ? 'active' : ''} ${v <= 30 ? 'low' : ''}" data-action="set-accuracy" data-value="${v}" aria-pressed="${acc === v}">${v}%</button>
  `).join('');
  const accuracyWarn = acc < 99
    ? `<div class="warn-note ${acc <= 30 ? 'red' : ''}">${icon('alert', 14)}<span>${acc <= 30
        ? '30% 档仅用于测试流程：大部分客观题会被改成干扰答案，提交前必须核对。'
        : `会选择部分客观题改成干扰答案，让目标正确率接近 ${acc}%；提交前会暂停，列出「原答案 → 提交答案」让你确认。`}</span></div>`
    : `<div class="warn-note info">${icon('info', 14)}<span>${cfg.run.highAccuracy ? '99% 档默认对客观题做 3 次独立作答并取多数结果；三次不一致的题会被标注，建议重点核对。' : '99% 档当前为单次作答。开启「高正确率（三票多数）」可提高稳定性。'}</span></div>`;

  const switchBtn = (key, on) => `<button type="button" class="switch ${on ? 'on' : ''}" role="switch" aria-checked="${on}" aria-label="切换设置" data-action="toggle-setting" data-key="${key}"></button>`;

  const privacyRows = `
    <div class="privacy-row"><span>AI API Key</span><span>${aiSaved ? `已保存 ${esc(cfg.ai.apiKeyHint)}` : '未保存'}</span></div>
    <div class="privacy-row"><span>学习通密码</span><span>${cfg.chaoxing.hasPassword ? '已保存' : '未保存'}</span></div>
    <div class="privacy-row"><span>作业缓存</span><span>${works.length} 项</span></div>
    <div class="privacy-row"><span>运行日志</span><span>${(run.logs || []).length} 条</span></div>
    <div class="privacy-row"><span>本机数据目录</span><span>data/（不提交到 Git）</span></div>
  `;

  const displayName = loggedIn ? (cfg.chaoxing.demo ? '演示账号' : '学习通账号') : '本机用户';
  const avatarChar = loggedIn ? (cfg.chaoxing.demo ? '演' : '学') : '本';

  return `
    <div class="page-head">
      <div>
        <h1>我的</h1>
        <p class="sub">AI 引擎、账号与运行策略</p>
      </div>
    </div>
    <section class="profile-card">
      <div class="profile-avatar">${esc(avatarChar)}</div>
      <div>
        <div class="profile-name">${esc(displayName)}</div>
        <div class="profile-sub">所有设置与密钥只保存在这台设备</div>
        <div class="profile-pills">
          <span class="pill ${aiSaved || demoConnected ? 'green' : 'amber'}"><span class="pdot"></span>${demoConnected ? '演示解答' : aiSaved ? 'AI 已配置' : 'AI 未配置'}</span>
          <span class="pill ${loggedIn ? 'green' : 'amber'}"><span class="pdot"></span>${loggedIn ? (cfg.chaoxing.demo ? '演示账号' : '学习通已连接') : '账号未连接'}</span>
          <span class="pill"><span class="pdot"></span>目标 ${acc}%</span>
        </div>
      </div>
    </section>

    <section class="settings-section" id="sec-ai">
      <div class="section-head">
        <h2>AI 引擎</h2>
        <span class="hint">OpenAI 兼容接口</span>
      </div>
      <div class="form-card">
        ${aiSaved
          ? `<div class="saved-line"><span style="display:flex;align-items:center;gap:6px">${icon('checkCircle', 14)} 已保存 API Key ${esc(cfg.ai.apiKeyHint)}</span><button type="button" class="link danger" data-action="clear-key-confirm">清除 Key</button></div>`
          : `<div class="saved-line warn"><span style="display:flex;align-items:center;gap:6px">${icon('info', 14)} 尚未保存 API Key；演示模式无需 Key</span></div>`}
        <form id="ai-form" data-form="ai" autocomplete="off" novalidate>
          <div class="form-grid">
            <div class="field">
              <div class="field-label"><span>服务商</span></div>
              <select class="input" id="ai-provider" name="provider">${providerOptions}</select>
            </div>
            <div class="field">
              <div class="field-label"><span>模型</span></div>
              <input class="input" id="ai-model" name="model" value="${esc(aiDraft.model)}" placeholder="deepseek-chat" autocapitalize="off" spellcheck="false">
            </div>
          </div>
          <div class="field">
            <div class="field-label"><span>接口地址（Base URL）</span></div>
            <input class="input" id="ai-base-url" name="baseUrl" value="${esc(aiDraft.baseUrl)}" placeholder="https://api.deepseek.com" inputmode="url" autocapitalize="off" spellcheck="false">
          </div>
          <div class="field">
            <div class="field-label"><span>API Key</span><span class="muted">不会回显已保存的 Key</span></div>
            <div class="input-wrap">
              <input class="input" id="ai-api-key" name="apiKey" type="password" value="${esc(aiDraft.apiKey)}" placeholder="${esc(keyPlaceholder)}" autocomplete="new-password" autocapitalize="off" spellcheck="false">
              <button type="button" class="input-reveal" data-action="toggle-secret" data-target="ai-api-key" aria-label="显示或隐藏 API Key">${icon('eye', 17)}</button>
            </div>
          </div>
          <div class="form-actions">
            <button type="button" class="btn btn-soft" data-action="test-ai">${icon('wifi', 16)} 测试连接</button>
            <button type="submit" class="btn btn-primary">${icon('check', 17)} 保存设置</button>
          </div>
        </form>
        ${testResultHTML}
        <p class="muted-note">接口需兼容 <code>/chat/completions</code>。DeepSeek 的接口地址一般填 <code>https://api.deepseek.com</code>，模型填 <code>deepseek-chat</code>；Key 只在保存时提交给本机服务。</p>
      </div>
    </section>

    <section class="settings-section" id="sec-cx">
      <div class="section-head">
        <h2>学习通</h2>
        <span class="hint">${loggedIn ? '已连接' : '未连接'}</span>
      </div>
      <div class="form-card">
        <div class="segmented" role="tablist" aria-label="账号模式">
          <button type="button" class="${tab === 'demo' ? 'active' : ''}" data-action="cx-tab" data-tab="demo" aria-pressed="${tab === 'demo'}">${icon('sparkles', 15)} 演示模式</button>
          <button type="button" class="${tab === 'real' ? 'active' : ''}" data-action="cx-tab" data-tab="real" aria-pressed="${tab === 'real'}">${icon('link', 15)} 真实账号</button>
        </div>
        ${cxPanel}
        ${tab === 'real' && cfg.chaoxing.hasPassword && !realConnected
          ? `<p class="muted-note" style="margin-top:10px;display:flex;align-items:center;justify-content:space-between;gap:10px"><span>本机已保存账号密码</span><button type="button" class="link danger" data-action="clear-password-confirm">清除密码</button></p>`
          : ''}
      </div>
    </section>

    <section class="settings-section" id="sec-run">
      <div class="section-head">
        <h2>运行策略</h2>
        <span class="hint">修改后即时保存</span>
      </div>
      <div class="form-card">
        <div class="accuracy-block">
          <div class="accuracy-head"><span>目标正确率（近似）</span><span class="accuracy-value">${acc}%</span></div>
          <div class="segmented accuracy" role="group" aria-label="目标正确率">${accuracyOptions}</div>
          <div class="accuracy-note">只作用于单选、多选、判断、填空题，按题数比例近似调整；不会改变主观题。</div>
          ${accuracyWarn}
        </div>
        <div class="setting-row">
          <div>
            <div class="setting-title">自动提交</div>
            <div class="setting-desc">开启：解完直接提交。关闭：先保存作答，由你逐项确认提交。</div>
          </div>
          ${switchBtn('autoSubmit', cfg.run.autoSubmit)}
        </div>
        <div class="setting-row">
          <div>
            <div class="setting-title">主观题确认</div>
            <div class="setting-desc">遇到简答、写作、翻译、编程等主观题时暂停，检查答案后再继续。</div>
          </div>
          ${switchBtn('confirmSubjective', cfg.run.confirmSubjective)}
        </div>
        <div class="setting-row">
          <div>
            <div class="setting-title">高正确率（三票多数）</div>
            <div class="setting-desc">仅 99% 档生效：客观题独立作答 3 次并取多数结果。</div>
          </div>
          ${switchBtn('highAccuracy', cfg.run.highAccuracy)}
        </div>
        <div class="setting-row">
          <div>
            <div class="setting-title">单项超时</div>
            <div class="setting-desc">AI 单次请求的最长等待时间，超时后这项作业记为失败。</div>
          </div>
          <div class="timeout-row">
            <input class="input" id="run-timeout" type="number" min="30" max="300" step="10" value="${Number(cfg.run.timeoutSec)}" inputmode="numeric" aria-label="单项超时秒数">
            <span>秒</span>
          </div>
        </div>
        <p class="muted-note">运行中的队列会沿用开始时的策略；修改会从下一次运行开始生效。</p>
      </div>
    </section>

    <section class="settings-section" id="sec-privacy">
      <div class="section-head">
        <h2>数据与隐私</h2>
        <span class="hint">仅保存在本机</span>
      </div>
      <div class="form-card">
        ${privacyRows}
        <div class="action-grid">
          <button type="button" class="btn btn-ghost btn-sm" data-action="install-app">${icon('download', 15)} ${isStandalone() ? '已在桌面运行' : '安装到桌面'}</button>
          <button type="button" class="btn btn-danger btn-sm" data-action="clear-all-confirm" ${ACTIVE_RUN.includes(run.status) ? 'disabled' : ''}>${icon('trash', 15)} 清除全部数据</button>
        </div>
        <p class="muted-note">清除会删除账号、API Key、作业缓存和运行记录，且不能恢复。运行中的队列需要先停止。</p>
      </div>
    </section>

    <section class="settings-section">
      <div class="about-card">
        <strong>作业助手 · 手机版 v${esc(d.version || '1.0.0')}</strong><br>
        非官方工具，与超星学习通无关。本应用在本机运行，学习通账号与 AI Key 只写入本机数据目录。
        <div class="about-links">
          <span>灵感来自 GitHub 项目 Chaoxing-Homework-Assistant</span>
          <a href="https://github.com/3462974075-jpg/chaoxing-homework-assistant" target="_blank" rel="noopener noreferrer">查看</a>
        </div>
      </div>
    </section>
  `;
}

/* ==========================================================================
   sheets
   ========================================================================== */

function closeSheet() {
  if (!state.sheet) return;
  state.sheet = null;
  renderSheet();
}

function renderSheet(preserveScroll = false) {
  const root = $('#overlay-root');
  if (!root) return;
  const s = state.sheet;
  if (!s) {
    root.innerHTML = '';
    document.body.classList.remove('sheet-open');
    return;
  }
  const prev = preserveScroll ? $('.sheet-body')?.scrollTop || 0 : 0;
  let inner = '';
  if (s.type === 'work') inner = sheetWorkHTML(s);
  else if (s.type === 'task') inner = sheetTaskHTML(s);
  else if (s.type === 'await') inner = sheetAwaitHTML(s);
  else if (s.type === 'confirm') inner = sheetConfirmHTML(s);
  else if (s.type === 'install') inner = sheetInstallHTML();
  else inner = `<div class="sheet-head"><div><h2 class="sheet-title">提示</h2></div><button type="button" class="sheet-close" data-action="close-sheet" aria-label="关闭">${icon('x', 18)}</button></div><div class="sheet-body"><p class="sheet-message">内容已更新，请关闭后重试。</p></div>`;
  root.innerHTML = `<div class="sheet-backdrop"><div class="sheet" role="dialog" aria-modal="true">${inner}</div></div>`;
  document.body.classList.add('sheet-open');
  if (preserveScroll) {
    const body = $('.sheet-body');
    if (body) body.scrollTop = prev;
  }
}

function sheetHeader({ kicker = '', title = '', sub = '', close = true }) {
  return `
    <div class="grabber"></div>
    <div class="sheet-head">
      <div style="min-width:0">
        ${kicker ? `<div class="sheet-kicker">${esc(kicker)}</div>` : ''}
        <h2 class="sheet-title">${esc(title)}</h2>
        ${sub ? `<div class="sheet-sub">${sub}</div>` : ''}
      </div>
      ${close ? `<button type="button" class="sheet-close" data-action="close-sheet" aria-label="关闭">${icon('x', 18)}</button>` : ''}
    </div>
  `;
}

function questionsPreviewHTML(questions) {
  return (questions || []).map((q, i) => `
    <div class="sheet-q">
      <div class="q-head">
        <span class="q-num">第 ${i + 1} 题</span>
        <span class="badge gray">${esc(q.typeName || TYPE_LABEL[q.type] || '题目')}</span>
        ${q.hasImage ? `<span class="badge amber">${icon('eye', 11)} 含图片</span>` : ''}
      </div>
      <p class="q-stem">${esc(q.stem || '（无题干）')}</p>
      ${q.options?.length ? `<div class="q-opts">${q.options.map((o) => `<div class="q-opt"><b>${esc(o.key)}</b><span>${esc(o.text)}</span></div>`).join('')}</div>` : ''}
    </div>
  `).join('');
}

function sheetWorkHTML(s) {
  const live = findWork(s.id) || s.work;
  if (!live && !s.work) {
    return `${sheetHeader({ kicker: '作业详情', title: '找不到这项作业' })}<div class="sheet-body"><div class="error-box"><b>作业可能已经刷新或移除</b>请关闭后重新刷新作业列表。</div></div><div class="sheet-actions"><button type="button" class="btn btn-ghost" data-action="close-sheet">关闭</button></div>`;
  }
  const opened = s.work || live;
  const info = { ...(live || {}), ...(opened || {}) };
  const questions = opened?.questions || live?.questions || [];
  const todo = isTodo(live || info);
  const selected = state.selected.has(String(s.id));
  const loading = Boolean(s.loading);
  const error = s.error;

  let preview;
  if (loading) {
    preview = `<div class="loading-block"><span class="spinner"></span><span>正在打开作业并读取题目…</span></div>`;
  } else if (error) {
    preview = `
      <div class="error-box"><b>题目读取失败</b>${esc(error.message || '')}${error.hint ? `<br>${esc(error.hint)}` : ''}</div>
      <div class="result-actions"><button type="button" class="btn btn-soft btn-sm" data-action="retry-open" data-id="${esc(s.id)}">${icon('refresh', 14)} 重新读取</button></div>
    `;
  } else if (questions.length) {
    preview = `<div class="q-section-title">题目预览 <span>${questions.length} 题</span></div>${questionsPreviewHTML(questions)}`;
  } else if (todo) {
    preview = `<p class="preview-hint">题目尚未读取。可以直接运行这项作业，系统会在运行时获取题目并解答。</p>`;
  } else {
    preview = `<div class="sheet-note">这项作业已经结束，题目预览需要在学习通中查看。</div>`;
  }

  return `
    ${sheetHeader({
      kicker: info.courseName || '作业详情',
      title: info.name || '作业',
      sub: workTitleBadgeHtml(info),
    })}
    <div class="sheet-body">
      <div class="sheet-meta">
        <div class="meta-box"><span>截止</span><b>${esc(fmtLeft(info))}</b></div>
        <div class="meta-box"><span>题型</span><b>${esc(kindMeta(info.kind).label)}</b></div>
        <div class="meta-box"><span>题目数量</span><b>${questions.length || info.questionCount || '打开后获取'}${questions.length || info.questionCount ? ' 题' : ''}</b></div>
        <div class="meta-box"><span>状态</span><b>${esc(isCompleted(info) ? '已完成' : isExpired(info) ? '已截止' : (info.status && info.status !== '未知状态' ? info.status : '未提交'))}</b></div>
      </div>
      ${preview}
      ${!todo ? `<div class="sheet-note">${isCompleted(info) ? '这项作业已经完成，不能再次加入运行。' : '这项作业已经截止，不能加入运行。'}</div>` : ''}
      ${info.source === 'demo' ? `<div class="sheet-note">演示作业：题目、解答与提交都只在本机模拟，不会访问学习通。</div>` : ''}
      ${info.source === 'chapter-quiz' ? `<div class="sheet-note">章节测验来自章节任务点；题干里的字体混淆会在打开时自动还原。支持选择、判断、填空与简答题的自动填答。</div>` : ''}
    </div>
    <div class="sheet-actions">
      <button type="button" class="btn btn-ghost" data-action="sheet-toggle-work" data-id="${esc(s.id)}" ${todo ? '' : 'disabled'}>${selected ? '取消选择' : '选择这项'}</button>
      <button type="button" class="btn btn-primary" data-action="sheet-start-run" data-id="${esc(s.id)}" ${todo ? '' : 'disabled'}>${icon('play', 16)} 运行这项作业</button>
    </div>
  `;
}

function answerItemHTML(answer, index, question) {
  const type = answer.type || question?.type || '';
  const answerText = displayAnswer(answer.answer, type);
  const stem = question?.stem || '';
  const changed = Boolean(answer.changed);
  const original = changed ? displayAnswer(answer.originalAnswer, type) : '';
  return `
    <div class="answer-item">
      <div class="answer-head">
        <span class="answer-idx">第 ${index + 1} 题</span>
        <span class="badge gray">${esc(TYPE_LABEL[type] || type || '题目')}</span>
        ${changed ? `<span class="badge amber">已按目标正确率调整</span>` : ''}
        ${Number.isFinite(Number(answer.confidence)) && answer.confidence !== null ? `<span class="badge gray">可信度 ${Math.round(Number(answer.confidence) * 100)}%</span>` : ''}
      </div>
      ${stem ? `<p class="answer-stem"><strong>题目</strong>　${esc(stem)}</p>` : ''}
      ${changed ? `<div class="answer-changed">原答案：<s>${esc(original)}</s><em>→ 提交答案：${esc(answerText)}</em></div>` : ''}
      <div class="answer-text">${formatRich(answerText)}</div>
      ${answer.explanation ? `<div class="answer-exp"><b>解析</b>　${formatRich(answer.explanation)}</div>` : ''}
    </div>
  `;
}

function sheetTaskHTML(s) {
  const run = state.data.run;
  const task = findRunTask(s.id);
  if (!task) {
    return `${sheetHeader({ kicker: '作业详情', title: '找不到这项任务' })}<div class="sheet-body"><div class="error-box"><b>任务可能已经清除</b>请关闭这个面板后重试。</div></div><div class="sheet-actions"><button type="button" class="btn btn-ghost" data-action="close-sheet">关闭</button></div>`;
  }
  const meta = TASK_META[task.status] || TASK_META.queued;
  const badgeCls = { queued: 'gray', running: 'blue', awaiting: 'amber', saved: 'blue', done: 'green', failed: 'red', skipped: 'gray' }[task.status] || 'gray';
  const qmap = new Map((task.questions || []).map((q) => [String(q.id), q]));
  const liveWork = findWork(task.workId);
  for (const q of liveWork?.questions || []) if (!qmap.has(String(q.id))) qmap.set(String(q.id), q);
  const active = ACTIVE_RUN.includes(run.status);
  const answers = task.answers || [];
  const answerHTML = answers.length
    ? answers.map((a, i) => answerItemHTML(a, i, qmap.get(String(a.id)))).join('')
    : `<div class="loading-block">${task.status === 'running' ? '<span class="spinner"></span><span>正在解答，稍后回来看看…</span>' : task.status === 'queued' ? '<span class="spinner"></span><span>还在排队，轮到这项时会自动开始。</span>' : `<span>${task.status === 'failed' ? '还没有生成答案。' : '暂时没有可以展示的答案。'}</span>`}</div>`;

  let actions = '';
  if (task.status === 'saved') {
    actions = `
      <button type="button" class="btn btn-ghost btn-icon-only" data-action="copy-answers" data-id="${esc(task.id)}" aria-label="复制全部答案">${icon('copy', 17)}</button>
      ${active
        ? `<button type="button" class="btn btn-primary" disabled>队列结束后可提交</button>`
        : `<button type="button" class="btn btn-ghost" data-action="task-skip" data-id="${esc(task.id)}">暂不提交</button>
           <button type="button" class="btn btn-primary" data-action="task-submit" data-id="${esc(task.id)}">${icon('check', 16)} 提交这次作答</button>`}
    `;
  } else if (task.status === 'awaiting') {
    actions = `
      <button type="button" class="btn btn-ghost btn-icon-only" data-action="copy-answers" data-id="${esc(task.id)}" aria-label="复制全部答案">${icon('copy', 17)}</button>
      <button type="button" class="btn btn-primary" data-action="open-await">${icon('edit', 16)} 去确认</button>
    `;
  } else if (['failed', 'skipped'].includes(task.status) && !active) {
    const canRerun = liveWork && isTodo(liveWork);
    actions = `
      ${answers.length ? `<button type="button" class="btn btn-ghost btn-icon-only" data-action="copy-answers" data-id="${esc(task.id)}" aria-label="复制全部答案">${icon('copy', 17)}</button>` : ''}
      ${canRerun
        ? `<button type="button" class="btn btn-primary" data-action="task-rerun" data-id="${esc(task.id)}">${icon('refresh', 16)} 重新运行这项</button>`
        : `<button type="button" class="btn btn-ghost" data-action="close-sheet">关闭</button>`}
    `;
  } else if (answers.length) {
    actions = `<button type="button" class="btn btn-primary" data-action="copy-answers" data-id="${esc(task.id)}">${icon('copy', 16)} 复制全部答案</button>`;
  } else {
    actions = `<button type="button" class="btn btn-ghost" data-action="close-sheet">关闭</button>`;
  }

  return `
    ${sheetHeader({
      kicker: task.courseName || '作业详情',
      title: task.name || '作业',
      sub: `<span class="badge ${badgeCls}">${meta.label}</span> <span class="badge gray">${esc(kindMeta(task.kind).label)}</span>${task.questionCount ? ` <span class="muted">${task.questionCount} 题</span>` : ''}`,
    })}
    <div class="sheet-body">
      ${task.error ? `<div class="error-box" style="margin-bottom:12px"><b>${task.status === 'saved' ? '上一次提交没有成功' : '这项作业执行失败'}</b>${esc(task.error)}${task.hint ? `<br>${esc(task.hint)}` : ''}</div>` : ''}
      ${task.note ? `<p class="preview-hint" style="margin-bottom:8px">${esc(task.note)}</p>` : ''}
      ${task.changedCount ? `<div class="warn-note" style="margin:0 0 8px">${icon('alert', 14)}<span>按目标正确率 ${esc(String(run.settings?.targetAccuracy ?? ''))}% 调整了 ${task.changedCount} 道客观题；调整后的答案会以高亮标出。</span></div>` : ''}
      ${answerHTML}
      ${task.status === 'saved' && !active ? `<div class="sheet-note">提交会把这套答案重新填写到学习通作答页并提交，操作不可撤回。</div>` : ''}
      ${task.status === 'running' && !answers.length ? '' : ''}
    </div>
    <div class="sheet-actions ${actions.includes('暂不提交') ? '' : ''}">${actions}</div>
  `;
}

function sheetAwaitHTML(s) {
  const run = state.data.run;
  const awaiting = run.awaiting;
  const task = awaiting ? findRunTask(awaiting.taskId) : null;
  if (!awaiting || !task) {
    return `${sheetHeader({ kicker: '需要确认', title: '这项确认已处理' })}<div class="sheet-body"><p class="sheet-message">队列已经继续运行，不需要再处理这项确认。</p></div><div class="sheet-actions"><button type="button" class="btn btn-primary" data-action="close-sheet">好的</button></div>`;
  }
  const kind = awaiting.kind || 'subjective';
  const isAcc = kind === 'accuracy';
  const title = isAcc ? '核对调整后的答案' : '核对主观题答案';
  const autoSubmit = Boolean(run.settings?.autoSubmit);
  const qmap = new Map((task.questions || []).map((q) => [String(q.id), q]));
  let summary = '';
  if (isAcc) {
    const changed = (task.answers || []).map((a, i) => ({ a, i })).filter(({ a }) => a.changed);
    summary = `
      <div class="confirm-summary">
        ${changed.map(({ a, i }) => {
          const q = qmap.get(String(a.id));
          const orig = displayAnswer(a.originalAnswer, a.type);
          const now = displayAnswer(a.answer, a.type);
          const stem = q?.stem ? esc(q.stem).slice(0, 80) + (q.stem.length > 80 ? '…' : '') : '';
          return `<div class="row-line"><span>第 ${i + 1} 题</span><span>${stem ? `${stem}<br>` : ''}<s class="muted">${esc(orig)}</s> → <b>${esc(now)}</b></span></div>`;
        }).join('')}
      </div>
    `;
  } else {
    const subjective = (task.answers || []).filter((a) => ['short', 'other', 'attach'].includes(a.type));
    summary = `
      <div class="confirm-summary">
        ${subjective.map((a, i) => {
          const text = displayAnswer(a.answer, a.type);
          const short = text.length > 280 ? `${text.slice(0, 280)}…` : text;
          return `<div class="row-line"><span>第 ${(task.answers || []).indexOf(a) + 1} 题</span><span>${esc(short).replace(/\n/g, '<br>')}</span></div>`;
        }).join('')}
      </div>
    `;
  }
  return `
    ${sheetHeader({ kicker: '需要确认', title, sub: `${esc(task.courseName)} · ${esc(task.name)}` })}
    <div class="sheet-body">
      <div class="confirm-emblem">${icon(isAcc ? 'target' : 'edit', 24)}</div>
      <p class="sheet-message">${esc(awaiting.message || '')}${autoSubmit ? ` 确认后会继续填答并${run.engine === 'demo' ? '模拟提交' : '提交到学习通'}。` : ' 确认后会继续保存作答，稍后由你决定是否提交。'}</p>
      ${summary}
      <p class="muted-note">${isAcc ? '提交后的正确率是近似目标值，实际结果以学习通批改或页面反馈为准。' : '主观题没有唯一标准答案，提交前建议通读一遍，必要时到学习通里修改。'}${task.answers?.length ? ' 完整答案可在作业进度里查看。' : ''}</p>
    </div>
    <div class="sheet-actions">
      <button type="button" class="btn btn-ghost" data-action="confirm-await-skip">${icon('skip', 15)} 跳过这项</button>
      <button type="button" class="btn btn-primary" data-action="confirm-await-submit">${icon('check', 16)} ${autoSubmit ? '确认并提交' : '确认并保存'}</button>
    </div>
  `;
}

function sheetConfirmHTML(s) {
  const emblemCls = s.danger ? 'danger' : s.emblemCls || 'blue';
  const iconName = s.icon || (s.danger ? 'trash' : 'shield');
  return `
    ${sheetHeader({ kicker: s.kicker || '请确认', title: s.title || '确认操作' })}
    <div class="sheet-body">
      <div class="confirm-emblem ${emblemCls}">${icon(iconName, 24)}</div>
      <p class="sheet-message">${esc(s.message || '')}</p>
      ${s.summary ? `<div class="confirm-summary">${s.summary}</div>` : ''}
    </div>
    <div class="sheet-actions">
      <button type="button" class="btn btn-ghost" data-action="close-sheet">取消</button>
      <button type="button" class="btn ${s.danger ? 'btn-danger-solid' : 'btn-primary'}" data-action="confirm-yes">${esc(s.confirmLabel || '确认')}</button>
    </div>
  `;
}

function sheetInstallHTML() {
  return `
    ${sheetHeader({ kicker: '安装', title: '把作业助手放到桌面', sub: '安装后像普通 App 一样全屏打开' })}
    <div class="sheet-body">
      <div class="confirm-summary">
        <div class="row-line"><span>安卓 Chrome</span><span>点右上角菜单 →「添加到主屏幕」或「安装应用」</span></div>
        <div class="row-line"><span>iPhone Safari</span><span>点底部「分享」→「添加到主屏幕」</span></div>
        <div class="row-line"><span>电脑 Chrome / Edge</span><span>点地址栏右侧的安装图标，或菜单里的「安装作业助手」</span></div>
      </div>
      <p class="muted-note">如果浏览器支持安装，点击「安装到桌面」会直接弹出安装确认。安装后首次打开仍需要本机服务保持运行，数据都保存在这台设备。</p>
    </div>
    <div class="sheet-actions"><button type="button" class="btn btn-primary" data-action="close-sheet">知道了</button></div>
  `;
}

function openConfirm(options) {
  state.sheet = { type: 'confirm', ...options };
  renderSheet();
}

function openWorkSheet(id) {
  const work = findWork(id);
  if (!work) {
    toast('找不到这项作业，请刷新列表后再试', 'warn');
    return;
  }
  const hasPreview = Array.isArray(work.questions) && work.questions.length > 0;
  const remoteSource = work.source === 'real' || work.source === 'chapter-quiz';
  state.sheet = {
    type: 'work',
    id,
    work: hasPreview ? work : null,
    loading: !hasPreview && !work.completed && remoteSource,
    error: null,
  };
  renderSheet();
  if (state.sheet.loading) loadWorkPreview(id);
}

async function loadWorkPreview(id) {
  try {
    const res = await api('/api/works/open', { id });
    if (state.sheet?.type === 'work' && state.sheet.id === id) {
      state.sheet.work = res.work;
      state.sheet.loading = false;
      state.sheet.error = null;
      renderSheet();
    }
  } catch (err) {
    if (state.sheet?.type === 'work' && state.sheet.id === id) {
      state.sheet.loading = false;
      state.sheet.error = { message: err.message, hint: err.hint };
      renderSheet();
    }
  }
}

/* ==========================================================================
   actions
   ========================================================================== */

async function loginDemo() {
  await once('login-demo', async () => {
    try {
      const res = await api('/api/login', { demo: true });
      adoptState(res);
      state.cxTab = 'demo';
      state.drafts.login = null;
      state.aiTest = null;
      saveSelected();
      closeSheet();
      toast('已进入演示模式，数据只在本机模拟', 'success');
      if (state.view === 'me') renderPreserveScroll();
      else render();
      ensurePolling();
    } catch (err) {
      await handleError(err, { refresh: true });
    }
  });
}

async function submitLogin(form) {
  await once('login-real', async () => {
    const username = form.elements.username?.value.trim() || '';
    const password = form.elements.password?.value || '';
    const hasSavedPassword = Boolean(state.data.config.chaoxing.hasPassword);
    if (!username && !state.data.config.chaoxing.hasUsername) {
      toast('请先填写学习通账号', 'warn');
      return;
    }
    if (!password && !hasSavedPassword) {
      toast('请填写学习通密码', 'warn');
      return;
    }
    state.drafts.login = { username, password };
    const btn = form.querySelector('button[type="submit"]');
    setButtonLoading(btn, true, '正在登录并读取作业…');
    try {
      const res = await api('/api/login', { username, password });
      adoptState(res);
      state.drafts.login = null;
      state.cxTab = 'real';
      state.aiTest = null;
      saveSelected();
      toast(res.warning || '学习通连接成功，作业列表已刷新', res.warning ? 'warn' : 'success', 4400);
      renderPreserveScroll();
      ensurePolling();
    } catch (err) {
      setButtonLoading(btn, false);
      await handleError(err, { refresh: true });
    }
  });
}

async function saveAI(form) {
  await once('save-ai', async () => {
    const payload = aiDraftFromForm(form);
    if (!payload || !payload.baseUrl || !payload.model) {
      toast('请填写接口地址和模型名称', 'warn');
      return;
    }
    state.drafts.ai = payload;
    const btn = form.querySelector('button[type="submit"]');
    setButtonLoading(btn, true, '保存中…');
    try {
      const res = await api('/api/settings', { ai: payload });
      adoptState(res);
      state.drafts.ai = null;
      state.aiTest = null;
      toast('AI 设置已保存', 'success');
      renderPreserveScroll();
    } catch (err) {
      setButtonLoading(btn, false);
      await handleError(err, { refresh: true });
    }
  });
}

async function testAI(form) {
  const btn = form.querySelector('[data-action="test-ai"]');
  if (!btn || btn.disabled) return;
  const payload = aiDraftFromForm(form);
  if (!payload) return;
  state.drafts.ai = payload;
  if (!payload.apiKey && !state.data.config.ai.hasApiKey) {
    toast('请先填写 API Key，再测试连接', 'warn');
    return;
  }
  if (!payload.baseUrl || !payload.model) {
    toast('请填写接口地址和模型名称', 'warn');
    return;
  }
  setButtonLoading(btn, true, '测试中…');
  try {
    const res = await api('/api/ai/test', payload);
    state.aiTest = { ok: true, text: `连接成功 · ${res.latencyMs} ms · 模型回复「${res.reply || 'OK'}」` };
    toast('AI 接口连接成功', 'success');
  } catch (err) {
    state.aiTest = { ok: false, text: `${err.message}${err.hint ? `：${err.hint}` : ''}` };
    toast(err.message, 'error', 3800);
  } finally {
    if (state.view === 'me') renderPreserveScroll();
    else setButtonLoading(btn, false);
  }
}

function setButtonLoading(btn, loading, label = '处理中…') {
  if (!btn) return;
  if (loading) {
    if (!btn.dataset.originalHtml) btn.dataset.originalHtml = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner"></span> ${esc(label)}`;
  } else {
    btn.disabled = false;
    if (btn.dataset.originalHtml) {
      btn.innerHTML = btn.dataset.originalHtml;
      delete btn.dataset.originalHtml;
    }
  }
}

async function changeSetting(key, value) {
  await once(`setting-${key}`, async () => {
    try {
      const res = await api('/api/settings', { run: { [key]: value } });
      adoptState(res);
      renderPreserveScroll();
      ensurePolling();
    } catch (err) {
      await handleError(err, { refresh: true });
    }
  });
}

async function refreshWorks() {
  if (state.refreshing) return;
  if (!state.data.session?.loggedIn) {
    toast('请先连接学习通或进入演示模式', 'warn');
    navigate('me', { anchor: 'sec-cx' });
    return;
  }
  state.refreshing = true;
  renderPreserveScroll();
  try {
    const res = await api('/api/works/refresh', {});
    if (Array.isArray(res.works)) state.data.works = res.works;
    if (res.run) state.data.run = res.run;
    const fresh = await refreshState({ silent: true });
    toast(fresh ? `作业列表已刷新，共 ${fresh.works.length} 项` : '作业列表已刷新', 'success');
  } catch (err) {
    await handleError(err, { refresh: true });
  } finally {
    state.refreshing = false;
    renderPreserveScroll();
    ensurePolling();
  }
}

async function startRun(ids) {
  const list = [...new Set((ids || []).filter(Boolean).map(String))];
  if (!list.length) {
    toast('请先选择要运行的作业', 'warn');
    return;
  }
  await once('run-start', async () => {
    try {
      const res = await api('/api/run', { workIds: list });
      state.data.run = res.run;
      for (const id of list) state.selected.delete(String(id));
      saveSelected();
      closeSheet();
      toast(`已开始运行 ${list.length} 项作业`, 'info');
      navigate('run');
    } catch (err) {
      await handleError(err, { refresh: true });
    }
  });
}

async function runControl(action) {
  await once(`run-${action}`, async () => {
    try {
      const res = await api(`/api/run/${action}`, {});
      if (res.run) state.data.run = res.run;
      state.lastRunSig = '';
      renderPreserveScroll();
      ensurePolling();
      if (action === 'stop') toast('正在停止队列…', 'warn');
      else if (action === 'pause') toast('已暂停，当前步骤结束后会停住', 'info');
      else if (action === 'resume') toast('已继续运行', 'info');
    } catch (err) {
      await handleError(err, { refresh: true });
    }
  });
}

async function clearRunRow(sheet) {
  const res = await api('/api/run/reset', {});
  state.data.run = res.run || emptyRunObj();
  closeSheet();
  toast('运行记录已清除', 'success');
  render();
  ensurePolling();
}

async function resolveAwait(decision) {
  const awaiting = state.data.run.awaiting;
  if (!awaiting) {
    closeSheet();
    return;
  }
  const taskId = awaiting.taskId;
  await once(`await-${taskId}`, async () => {
    closeSheet();
    try {
      const res = await api('/api/run/confirm', { taskId, decision });
      if (res.run) state.data.run = res.run;
      state.lastRunSig = '';
      toast(decision === 'skip' ? '已跳过这项作业' : '已确认，继续运行', decision === 'skip' ? 'info' : 'success');
      renderPreserveScroll();
      ensurePolling();
    } catch (err) {
      await handleError(err, { refresh: true });
      renderPreserveScroll();
      ensurePolling();
    }
  });
}

async function taskConfirm(taskId, decision) {
  await once(`task-${taskId}`, async () => {
    try {
      const res = await api('/api/run/confirm', { taskId, decision });
      if (res.run) state.data.run = res.run;
      state.lastRunSig = '';
      const task = findRunTask(taskId);
      if (decision === 'skip') toast('已取消提交这项作答', 'info');
      else if (task?.status === 'done') toast('提交成功', 'success');
      else if (task?.status === 'saved' && task.error) toast(task.error, 'error', 4400);
      const fresh = await refreshState({ silent: true });
      if (fresh) {
        renderTopbar();
        renderMainOnly();
        renderTabs();
      } else {
        renderPreserveScroll();
      }
      ensurePolling();
      if (state.sheet) renderSheet(true);
    } catch (err) {
      await handleError(err, { refresh: true });
      if (state.sheet) renderSheet(true);
    }
  });
}

async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch { return false; }
  }
}

async function copyTaskAnswers(taskId) {
  const task = findRunTask(taskId);
  if (!task) {
    toast('找不到这项任务的答案', 'warn');
    return;
  }
  const qmap = new Map((task.questions || []).map((q) => [String(q.id), q]));
  const lines = [`${task.courseName || ''} · ${task.name || ''}`, ''];
  (task.answers || []).forEach((a, i) => {
    const q = qmap.get(String(a.id));
    lines.push(`${i + 1}. ${q?.stem || ''}`);
    lines.push(`答案：${displayAnswer(a.answer, a.type).replace(/\n/g, ' | ')}`);
    if (a.changed) lines.push(`（原答案：${displayAnswer(a.originalAnswer, a.type).replace(/\n/g, ' | ')}）`);
    lines.push('');
  });
  const text = lines.join('\n').trim();
  if (!text) {
    toast('还没有可以复制的答案', 'warn');
    return;
  }
  const ok = await copyToClipboard(text);
  toast(ok ? '全部答案已复制' : '复制没有成功，请长按答案手动复制', ok ? 'success' : 'warn');
}

async function runConfirmedAction(sheet) {
  if (!sheet?.action) return;
  await once(`confirm-${sheet.action}`, async () => {
    try {
      if (sheet.action === 'clear-key') {
        const res = await api('/api/settings', { ai: { clearKey: true } });
        adoptState(res);
        state.drafts.ai = null;
        state.aiTest = null;
        closeSheet();
        toast('API Key 已清除', 'success');
        renderPreserveScroll();
      } else if (sheet.action === 'clear-password') {
        const res = await api('/api/settings', { chaoxing: { clearPassword: true } });
        adoptState(res);
        state.drafts.login = null;
        closeSheet();
        toast('学习通密码已清除', 'success');
        renderPreserveScroll();
      } else if (sheet.action === 'logout') {
        const res = await api('/api/logout', {});
        adoptState(res);
        state.cxTab = null;
        state.drafts.login = null;
        state.aiTest = null;
        saveSelected();
        closeSheet();
        toast('已退出当前账号', 'success');
        renderPreserveScroll();
        ensurePolling();
      } else if (sheet.action === 'clear-run') {
        await clearRunRow(sheet);
      } else if (sheet.action === 'clear-all') {
        const res = await api('/api/privacy/clear', {});
        state.selected.clear();
        saveSelected();
        state.cxTab = null;
        state.drafts = { ai: null, login: null };
        state.aiTest = null;
        state.worksFilter = 'all';
        state.workCategory = 'all';
        state.search = '';
        state.collapsedCourses.clear();
        state.refreshing = false;
        state.lastRunSig = '';
        adoptState(res);
        closeSheet();
        state.sheet = null;
        renderSheet();
        toast('本机保存的全部数据已清除', 'success');
        state.view = 'home';
        if (location.hash !== '#home') history.replaceState(null, '', '#home');
        localStorage.setItem('hm.view', 'home');
        window.scrollTo(0, 0);
        render();
        ensurePolling();
      } else {
        throw new Error('未知操作');
      }
    } catch (err) {
      await handleError(err, { refresh: true });
    }
  });
}

const ACTIONS = {
  'close-sheet': () => closeSheet(),
  'go-me-ai': () => navigate('me', { anchor: 'sec-ai' }),
  'go-me-cx': () => navigate('me', { anchor: 'sec-cx' }),
  'go-me-privacy': () => navigate('me', { anchor: 'sec-privacy' }),
  'go-works': () => navigate('works'),
  'go-run': () => navigate('run'),

  'login-demo': loginDemo,
  'home-start': () => {
    if (state.selected.size > 0) startRun([...state.selected]);
    else navigate('works');
  },
  'refresh-works': refreshWorks,
  'refresh-ai-usage': async () => {
    state.aiUsageTried = true;
    await loadAIUsage(true);
  },
  'play-all-videos': async () => {
    try {
      const res = await api('/api/videos/play', { all: true });
      adoptState(res);
      startVideoRunPolling();
      renderPreserveScroll();
      toast('开始自动看视频：每节完成后自动进入下一节', 'info', 3600);
    } catch (err) {
      await handleError(err, { refresh: true });
    }
  },
  'play-video': async (el) => {
    const id = el.dataset.id;
    try {
      const res = await api('/api/videos/play', { videoId: id });
      adoptState(res);
      startVideoRunPolling();
      renderPreserveScroll();
      toast('开始自动完成视频，学习通确认完成后会显示已完成', 'info', 3600);
    } catch (err) {
      await handleError(err, { refresh: true });
    }
  },
  'stop-video': async () => {
    try {
      const res = await api('/api/videos/stop', {});
      adoptState(res);
      startVideoRunPolling();
      renderPreserveScroll();
    } catch (err) { await handleError(err, { refresh: true }); }
  },
  'scan-chapter-quizzes': async () => {
    const d = state.data;
    if (!d.session?.loggedIn || d.config?.chaoxing?.demo) {
      toast('章节测验扫描只支持真实学习通账号', 'info');
      return;
    }
    await once('quiz-scan', async () => {
      try {
        const res = await api('/api/works/chapter-quizzes', {});
        adoptState(res);
        toast(state.view === 'video' ? '开始扫描视频，结果会出现在视频页' : '开始扫描章节测验，找到的测验会陆续出现在列表里', 'info');
        renderPreserveScroll();
        startQuizScanPolling();
      } catch (err) {
        await handleError(err, { refresh: true });
      }
    });
  },

  'toggle-work': (el) => {
    toggleWorkSelection(el.dataset.id);
    renderPreserveScroll();
  },
  'open-work': (el) => openWorkSheet(el.dataset.id),
  'toggle-course': (el) => {
    const key = el.dataset.course;
    if (state.collapsedCourses.has(key)) state.collapsedCourses.delete(key);
    else state.collapsedCourses.add(key);
    renderPreserveScroll();
  },
  'clear-search': () => {
    state.search = '';
    renderPreserveScroll();
  },
  'clear-filters': () => {
    state.search = '';
    state.worksFilter = 'all';
    state.workCategory = 'all';
    renderPreserveScroll();
  },
  'select-all': () => {
    const todo = state.data.works.filter((w) => matchesCategory(w, state.workCategory) && isTodo(w));
    const allSelected = todo.length > 0 && todo.every((w) => state.selected.has(String(w.id)));
    if (allSelected) {
      for (const w of todo) state.selected.delete(String(w.id));
    } else {
      for (const w of todo) state.selected.add(String(w.id));
    }
    saveSelected();
    renderPreserveScroll();
  },
  'clear-selection': () => {
    state.selected.clear();
    saveSelected();
    renderPreserveScroll();
  },
  'run-selected': () => startRun([...state.selected]),
  'sheet-toggle-work': (el) => {
    toggleWorkSelection(el.dataset.id);
    renderPreserveScroll();
    renderSheet(true);
  },
  'sheet-start-run': (el) => {
    const work = findWork(el.dataset.id);
    if (!work || !isTodo(work)) {
      toast('这项作业已经完成或截止，不能运行', 'warn');
      return;
    }
    startRun([work.id]);
  },
  'retry-open': async (el) => {
    if (!state.sheet) return;
    state.sheet.loading = true;
    state.sheet.error = null;
    state.sheet.work = null;
    renderSheet();
    await loadWorkPreview(el.dataset.id);
  },

  'open-task': (el) => {
    const task = findRunTask(el.dataset.id);
    if (!task) {
      toast('找不到这项任务', 'warn');
      return;
    }
    state.sheet = { type: 'task', id: task.id };
    renderSheet();
  },
  'open-await': () => {
    if (!state.data.run?.awaiting) {
      toast('当前没有等待确认的内容', 'info');
      return;
    }
    state.sheet = { type: 'await' };
    renderSheet();
  },
  'run-pause': () => runControl('pause'),
  'run-resume': () => runControl('resume'),
  'run-stop': () => runControl('stop'),
  'clear-run-confirm': () => openConfirm({
    title: '清除这次运行记录？',
    message: '运行进度、答案和日志会从本机清除；已提交到学习通的作业不受影响。',
    confirmLabel: '清除记录',
    action: 'clear-run',
    icon: 'trash',
  }),
  'confirm-await-submit': () => resolveAwait('submit'),
  'confirm-await-skip': () => resolveAwait('skip'),
  'task-submit': (el) => taskConfirm(el.dataset.id, 'submit'),
  'task-skip': (el) => taskConfirm(el.dataset.id, 'skip'),
  'task-rerun': (el) => {
    const task = findRunTask(el.dataset.id);
    if (!task) return;
    const work = findWork(task.workId);
    if (!work || !isTodo(work)) {
      toast('这项作业已经完成或截止，不能重新运行', 'warn');
      return;
    }
    closeSheet();
    startRun([task.workId]);
  },
  'copy-answers': (el) => copyTaskAnswers(el.dataset.id),
  'copy-video-script-url': async () => {
    const url = `${location.origin}/userscripts/cx-video-stealth.user.js`;
    const ok = await copyToClipboard(url);
    toast(ok ? '脚本地址已复制' : '复制没有成功，请长按脚本地址手动复制', ok ? 'success' : 'warn');
  },

  'test-ai': (el) => testAI(el.closest('form')),
  'clear-key-confirm': () => openConfirm({
    title: '清除已保存的 API Key？',
    message: '清除后，真实账号模式需要重新填写 API Key 才能解答；演示模式不受影响。',
    confirmLabel: '清除 Key',
    danger: true,
    action: 'clear-key',
  }),
  'clear-password-confirm': () => openConfirm({
    title: '清除已保存的学习通密码？',
    message: '清除后再次登录真实账号需要重新输入密码，已保存的登录态不受影响。',
    confirmLabel: '清除密码',
    danger: true,
    action: 'clear-password',
  }),
  'toggle-secret': (el) => {
    const input = document.getElementById(el.dataset.target);
    if (!input) return;
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    el.innerHTML = icon(show ? 'eyeOff' : 'eye', 17);
    el.setAttribute('aria-label', show ? '隐藏内容' : '显示内容');
  },
  'cx-tab': (el) => {
    state.cxTab = el.dataset.tab === 'real' ? 'real' : 'demo';
    renderPreserveScroll();
  },
  'logout-confirm': () => openConfirm({
    title: '退出当前账号？',
    message: '本机保存的登录态和作业缓存会被清除；演示模式与真实账号模式之间的切换不受影响。',
    confirmLabel: '退出账号',
    action: 'logout',
    icon: 'logout',
  }),
  'toggle-setting': (el) => {
    const key = el.dataset.key;
    const current = Boolean(state.data.config?.run?.[key]);
    changeSetting(key, !current);
  },
  'set-accuracy': (el) => {
    const value = Number(el.dataset.value);
    if (![99, 90, 80, 60, 30].includes(value)) return;
    if (Number(state.data.config?.run?.targetAccuracy) === value) return;
    changeSetting('targetAccuracy', value);
  },
  'install-app': async () => {
    if (isStandalone()) {
      toast('当前已经在桌面模式运行', 'info');
      return;
    }
    if (state.installPrompt) {
      const promptEvent = state.installPrompt;
      state.installPrompt = null;
      try {
        promptEvent.prompt();
        const choice = await promptEvent.userChoice;
        if (choice?.outcome === 'accepted') toast('正在安装到桌面…', 'success');
        else toast('已取消安装', 'info');
      } catch {
        toast('安装没有成功，请用浏览器菜单手动添加', 'warn');
      }
      return;
    }
    state.sheet = { type: 'install' };
    renderSheet();
  },
  'clear-all-confirm': () => openConfirm({
    title: '清除本机全部数据？',
    message: '账号、密码、API Key、作业缓存、运行记录都会从这台设备删除，且不能恢复。',
    summary: '如果你只是想更换账号，使用「退出账号」即可。',
    confirmLabel: '全部清除',
    danger: true,
    action: 'clear-all',
  }),
  'confirm-yes': (el) => {
    const sheet = state.sheet;
    if (!sheet || sheet.type !== 'confirm') return;
    if (el.disabled) return;
    el.disabled = true;
    runConfirmedAction(sheet);
  },
};

function toggleWorkSelection(id) {
  const work = findWork(id);
  if (!work) return;
  if (!isTodo(work)) {
    toast('这项作业已经完成或截止，不能加入运行', 'warn');
    return;
  }
  const key = String(id);
  if (state.selected.has(key)) state.selected.delete(key);
  else state.selected.add(key);
  saveSelected();
}

/* ==========================================================================
   polling
   ========================================================================== */

function startVideoRunPolling() {
  if (state.videoTimer) return;
  state.videoTimer = setInterval(async () => {
    let data;
    try { data = await api('/api/state'); } catch { return; }
    const previous = state.data.videoRun || {};
    adoptState(data);
    const vr = data.videoRun || { status: 'idle' };
    if (vr.status === 'running') {
      if (state.view === 'video') renderPreserveScroll();
      return;
    }
    clearInterval(state.videoTimer);
    state.videoTimer = null;
    if (state.view === 'video') renderPreserveScroll();
    if (vr.status === 'done' && previous.status === 'running') {
      if (Number(vr.total) > 1) {
        const badge = Number(vr.failedCount) > 0 ? 'warn' : 'success';
        toast(`自动看视频结束：成功 ${Number(vr.completedCount) || 0} 节，失败 ${Number(vr.failedCount) || 0} 节`, badge, 4800);
      } else {
        toast(`视频完成：${vr.name || ''}，学习通任务点已完成`, 'success', 4200);
      }
    } else if (vr.status === 'error' && previous.status === 'running') {
      toast(`视频自动完成失败：${vr.error || vr.message || '未知原因'}`, 'error', 4600);
    } else if (vr.status === 'stopped' && previous.status === 'running') {
      toast(`已停止自动看视频，成功 ${Number(vr.completedCount) || 0} 节，失败 ${Number(vr.failedCount) || 0} 节`, 'info', 4200);
    }
  }, 3000);
}

function startQuizScanPolling() {
  if (state.scanTimer) return;
  state.scanTimer = setInterval(async () => {
    let data;
    try {
      data = await api('/api/state');
    } catch {
      return;
    }
    const previous = state.data.quizScan || {};
    adoptState(data);
    const qs = data.quizScan || { status: 'idle' };
    if (qs.status === 'running') {
      if (state.view === 'works' || state.view === 'video') renderPreserveScroll();
      return;
    }
    clearInterval(state.scanTimer);
    state.scanTimer = null;
    if (qs.status === 'done' && previous.status === 'running') {
      toast(state.view === 'video' ? `视频列表已更新，共 ${(data.videos || []).length} 节` : `章节测验扫描完成，找到 ${qs.found || 0} 项`, 'success', 3600);
    } else if (qs.status === 'error') {
      toast(`章节测验扫描失败：${qs.error || '未知原因'}`, 'error', 4400);
    }
    if (state.view === 'works' || state.view === 'video') renderPreserveScroll();
    else renderTopbar();
    ensurePolling();
  }, 1600);
}

function ensurePolling() {
  const active = Boolean(state.data?.run && ACTIVE_RUN.includes(state.data.run.status));
  const should = active && state.view === 'run';
  if (should && !state.pollTimer) {
    state.pollTimer = setInterval(pollRun, 900);
  } else if (!should && state.pollTimer) {
    clearInterval(state.pollTimer);
    state.pollTimer = null;
  }
  if (state.data?.quizScan?.status === 'running') startQuizScanPolling();
}

function runSignature(run) {
  return JSON.stringify({
    status: run.status,
    awaiting: run.awaiting ? `${run.awaiting.taskId}:${run.awaiting.kind}` : '',
    progress: run.stats?.progress,
    stats: run.stats,
    logs: run.logs?.length,
    tasks: (run.tasks || []).map((t) => [t.id, t.status, t.stage, t.progress, t.changedCount, t.error || '', t.skipReason || '']),
  });
}

async function pollRun() {
  if (state.view !== 'run' || !state.data) {
    ensurePolling();
    return;
  }
  let data;
  try {
    data = await api('/api/state');
  } catch {
    return;
  }
  const prevStatus = state.data.run?.status;
  adoptState(data);
  const run = state.data.run;
  const el = $('.run-elapsed');
  if (el) el.textContent = elapsedOf(run);
  const sig = runSignature(run);
  if (sig !== state.lastRunSig) {
    state.lastRunSig = sig;
    renderTopbar();
    renderMainOnly();
    renderTabs();
  }
  if (prevStatus !== run.status && ['done', 'stopped'].includes(run.status)) {
    if (run.status === 'done') toast(`运行结束：提交 ${run.stats.done} 项，待提交 ${run.stats.saved} 项`, 'success', 3600);
    else toast('运行已停止', 'info');
  }
  ensurePolling();
}

/* ==========================================================================
   navigation & events
   ========================================================================== */

function navigate(view, { anchor = null, replace = false } = {}) {
  if (!VIEWS.includes(view)) view = 'home';
  state.view = view;
  localStorage.setItem('hm.view', view);
  if (location.hash !== `#${view}`) {
    if (replace) history.replaceState(null, '', `#${view}`);
    else history.pushState(null, '', `#${view}`);
  }
  if (view === 'run') state.lastRunSig = '';
  if (state.sheet) {
    state.sheet = null;
    renderSheet();
  }
  window.scrollTo(0, 0);
  render();
  ensurePolling();
  if (anchor) setTimeout(() => scrollToAnchor(anchor), 40);
  const targetView = view;
  refreshState({ silent: true }).then((data) => {
    if (!data || state.view !== targetView) return;
    renderTopbar();
    renderMainOnly();
    renderTabs();
    ensurePolling();
    if (anchor) setTimeout(() => scrollToAnchor(anchor), 50);
  });
}

function bindEvents() {
  document.addEventListener('click', async (ev) => {
    const backdrop = ev.target.closest('.sheet-backdrop');
    if (backdrop && ev.target === backdrop) {
      closeSheet();
      return;
    }
    const navEl = ev.target.closest('[data-nav]');
    if (navEl) {
      navigate(navEl.dataset.nav);
      return;
    }
    const categoryEl = ev.target.closest('[data-category]');
    if (categoryEl) {
      if (state.workCategory === categoryEl.dataset.category) return;
      state.workCategory = categoryEl.dataset.category;
      renderPreserveScroll();
      return;
    }
    const filterEl = ev.target.closest('[data-filter]');
    if (filterEl) {
      if (state.worksFilter === filterEl.dataset.filter) return;
      state.worksFilter = filterEl.dataset.filter;
      renderPreserveScroll();
      return;
    }
    const el = ev.target.closest('[data-action]');
    if (!el) return;
    const action = el.dataset.action;
    const fn = ACTIONS[action];
    if (!fn) {
      console.warn('[app] unknown action', action);
      return;
    }
    try {
      await fn(el, ev);
    } catch (err) {
      await handleError(err, { refresh: true });
    }
  });

  document.addEventListener('input', (ev) => {
    const t = ev.target;
    if (t instanceof HTMLElement && t.matches('[data-search]')) {
      state.search = t.value;
      filterWorksDom();
      return;
    }
    if (t?.id === 'ai-provider') return;
    const aiForm = t.closest?.('#ai-form');
    if (aiForm) {
      state.drafts.ai = aiDraftFromForm(aiForm);
      return;
    }
    const loginForm = t.closest?.('#cx-login-form');
    if (loginForm) {
      state.drafts.login = loginDraftFromForm(loginForm);
    }
  });

  document.addEventListener('change', async (ev) => {
    const t = ev.target;
    if (!(t instanceof HTMLElement)) return;
    if (t.id === 'ai-provider') {
      const form = t.closest('#ai-form');
      if (!form) return;
      const preset = PROVIDERS[t.value];
      const base = form.elements.baseUrl;
      const model = form.elements.model;
      if (preset && t.value !== 'custom') {
        if (base) base.value = preset.baseUrl;
        if (model) model.value = preset.model;
      }
      state.drafts.ai = aiDraftFromForm(form);
      return;
    }
    if (t.id === 'run-timeout') {
      const raw = Number(t.value);
      const cfgValue = Number(state.data.config?.run?.timeoutSec ?? 120);
      if (!Number.isFinite(raw)) {
        t.value = String(cfgValue);
        return;
      }
      const value = Math.min(300, Math.max(30, Math.round(raw)));
      if (value === cfgValue) {
        t.value = String(value);
        return;
      }
      const res = await once('setting-timeoutSec', async () => {
        try {
          const r = await api('/api/settings', { run: { timeoutSec: value } });
          return r;
        } catch (err) {
          await handleError(err, { refresh: true });
          return null;
        }
      });
      if (res) {
        adoptState(res);
        renderPreserveScroll();
      }
    }
  });

  document.addEventListener('submit', async (ev) => {
    const form = ev.target.closest('[data-form]');
    if (!form) return;
    ev.preventDefault();
    if (form.dataset.form === 'ai') await saveAI(form);
    else if (form.dataset.form === 'login') await submitLogin(form);
  });

  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && state.sheet) closeSheet();
  });

  window.addEventListener('popstate', () => {
    const v = viewFromHash() || 'home';
    state.view = v;
    localStorage.setItem('hm.view', v);
    if (state.sheet) {
      state.sheet = null;
      renderSheet();
    }
    if (v === 'run') state.lastRunSig = '';
    window.scrollTo(0, 0);
    render();
    ensurePolling();
    refreshState({ silent: true }).then((data) => {
      if (data && state.view === v) {
        render();
        ensurePolling();
      }
    });
  });

  window.addEventListener('beforeinstallprompt', (ev) => {
    ev.preventDefault();
    state.installPrompt = ev;
  });
  window.addEventListener('appinstalled', () => {
    state.installPrompt = null;
    toast('作业助手已安装到桌面', 'success');
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      refreshState({ silent: true }).then((data) => {
        if (!data) return;
        if (state.view !== 'me') {
          renderTopbar();
          renderMainOnly();
        }
        renderTabs();
        ensurePolling();
      });
    }
  });
}

/* ==========================================================================
   boot
   ========================================================================== */

async function init() {
  state.view = viewFromHash() || (VIEWS.includes(localStorage.getItem('hm.view')) ? localStorage.getItem('hm.view') : 'home');
  if (!location.hash) history.replaceState(null, '', `#${state.view}`);
  bindEvents();
  const data = await refreshState({ silent: true });
  if (data) adoptState(data);
  state.ready = true;
  const boot = $('#boot');
  if (boot) {
    boot.classList.add('hide');
    setTimeout(() => boot.remove(), 380);
  }
  render();
  ensurePolling();
  if (!data) toast('无法连接本机服务，请确认作业助手服务正在运行', 'error', 5000);
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
}

init();
