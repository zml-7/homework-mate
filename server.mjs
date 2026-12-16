import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DATA_DIR,
  ROOT,
  SESSION_FILE,
  WORK_RUN_FILE,
  WORKS_FILE,
  loadConfig,
  loadSecrets,
  publicConfig,
  resetLocalData,
  saveConfig,
  saveSecrets,
  updateConfig,
} from './src/config.mjs';
import { ChaoxingClient } from './src/cx.mjs';
import { buildDemoWorks, publicWork } from './src/demo-data.mjs';
import { Runner } from './src/runner.mjs';
import { callChat, extractJson, testAIConnection } from './src/solver.mjs';
import { decodeFontMap, applyFontMap } from './src/font.mjs';
import { playVideoInDesktopBrowser } from './src/video-runner.mjs';
import { getAIUsageSummary } from './src/ai-usage.mjs';
import {
  AppError,
  ensureDir,
  readBody,
  readJsonFile,
  sendError,
  sendJson,
  writeJsonFile,
} from './src/util.mjs';

const VERSION = '1.7.7';
const VIDEOS_FILE = path.join(DATA_DIR, 'chapter-videos.json');
/* --------------------------------------------------------- video quiz AI */

const VIDEO_TYPES = new Set(['single', 'multi', 'judge', 'fill', 'text', 'unknown']);

function videoOriginAllowed(origin) {
  if (!origin) return false;
  try {
    const u = new URL(origin);
    if (!/^https?:$/.test(u.protocol)) return false;
    if (u.hostname === '127.0.0.1' || u.hostname === 'localhost') return true;
    return /(^|\.)chaoxing\.(com|cn)$/i.test(u.hostname);
  } catch { return false; }
}

function setVideoCors(req, res) {
  const origin = String(req.headers.origin || '');
  if (videoOriginAllowed(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Max-Age', '600');
    if (String(req.headers['access-control-request-private-network'] || '').toLowerCase() === 'true') {
      res.setHeader('Access-Control-Allow-Private-Network', 'true');
    }
  }
}

function videoChoicesFromAi(reply, options, type) {
  const parsed = extractJson(reply);
  const raw = parsed?.answers?.[0]?.answer ?? parsed?.answer ?? parsed?.choices ?? parsed?.choices?.map?.((x) => x?.label ?? x);
  let labels;
  if (Array.isArray(raw)) labels = raw.map((x) => String(x ?? '').trim().toUpperCase());
  else labels = String(raw ?? '').toUpperCase().replace(/[^A-Z]/g, '').split('');
  const allowed = new Set(options.map((o) => String(o.label || '').toUpperCase()).filter(Boolean));
  labels = [...new Set(labels.filter((x) => allowed.has(x)))];
  if (type === 'multi') labels.sort();
  else labels = labels.slice(0, 1);
  if (!labels.length) {
    throw new AppError('AI 没有给出有效的弹题选项', { code: 'VIDEO_ANSWER_INVALID', status: 502 });
  }
  return labels;
}

async function answerVideoQuiz(body) {
  const type = VIDEO_TYPES.has(body?.type) ? body.type : 'unknown';
  let title = String(body?.title || '').trim().slice(0, 4000);
  const options = (Array.isArray(body?.options) ? body.options : [])
    .slice(0, 26)
    .map((o) => ({ label: String(o?.label || '').trim().toUpperCase().slice(0, 4), text: String(o?.text || '').trim().slice(0, 2000) }))
    .filter((o) => o.label && o.text);
  if (!title || !options.length) {
    throw new AppError('弹题内容不完整', { code: 'VIDEO_QUESTION_EMPTY', status: 400 });
  }
  if (typeof body?.html === 'string' && /cxSecretStyle/i.test(body.html)) {
    try {
      const map = decodeFontMap(body.html);
      if (map && Object.keys(map).length) {
        title = applyFontMap(title, map);
        for (const o of options) o.text = applyFontMap(o.text, map);
      }
    } catch (err) {
      console.warn('[video-answer] 字体还原失败，继续用原文:', err?.message || err);
    }
  }
  const labels = options.map((o) => o.label);
  const feedback = Array.isArray(body?.feedback) ? body.feedback.slice(-8).map((x) => String(x).slice(0, 12)) : [];
  const typeText = { single: '单选题', multi: '多选题', judge: '判断题', fill: '填空题', text: '简答题', unknown: '题目' }[type] || '题目';
  const config = loadConfig();
  const secrets = loadSecrets();
  const messages = [
    {
      role: 'system',
      content: '你是学习通视频弹题的答题助手。请严格依据题干和给定选项作答；不要编造选项。只输出一段 JSON，格式为 {"answers":[{"id":"1","answer":"A"}]}。单选题和判断题 answer 只填一个选项字母；多选题 answer 填所有正确选项字母并按字母顺序排列；不要输出解释或 Markdown。',
    },
    {
      role: 'user',
      content: [
        `题型：${typeText}`,
        `题干：${title}`,
        '选项：',
        ...options.map((o) => `${o.label}. ${o.text}`),
        feedback.length ? `已经试错过的答案（不要再选这些）：${feedback.join('、')}` : '',
        '请给出答案 JSON。',
      ].filter(Boolean).join('\n'),
    },
  ];
  const reply = await callChat({
    baseUrl: config.ai.baseUrl,
    apiKey: secrets.apiKey,
    model: config.ai.model,
    messages,
    temperature: 0,
    maxTokens: 180,
    timeoutMs: 45_000,
    category: 'video',
  });
  const choices = videoChoicesFromAi(reply, options, type);
  return { ok: true, choices };
}


const PUBLIC_DIR = path.join(ROOT, 'public');
const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT) || 8765;

ensureDir(DATA_DIR);
try { fs.chmodSync(DATA_DIR, 0o700); } catch {}

/* ------------------------------------------------------------------ session */

function emptySession() {
  return { demoLoggedIn: false, realLoggedIn: false, uid: '', cookies: [], savedAt: null };
}

let session = { ...emptySession(), ...(readJsonFile(SESSION_FILE, {}) || {}) };
if (!Array.isArray(session.cookies)) session.cookies = [];

function saveSession() {
  session.savedAt = new Date().toISOString();
  writeJsonFile(SESSION_FILE, session, 0o600);
}

function persistCookies(cookies) {
  session.cookies = cookies;
  saveSession();
}

function makeClient(cookies = []) {
  return new ChaoxingClient({ cookies, onChange: persistCookies });
}

let cx = makeClient(session.realLoggedIn ? session.cookies : []);

function isDemoMode() {
  return Boolean(loadConfig().chaoxing.demo);
}

function isLoggedIn() {
  return isDemoMode() ? Boolean(session.demoLoggedIn) : Boolean(session.realLoggedIn);
}

function ensureLoggedIn() {
  if (!isLoggedIn()) {
    throw new AppError('还没有连接学习通账号', {
      code: 'NOT_LOGGED_IN',
      status: 401,
      hint: '请先到「我的 → 学习通」登录，或进入演示模式体验。',
    });
  }
}

function ensureNotRunning() {
  if (runner.isActive()) {
    throw new AppError('队列正在运行，请先等待结束或停止当前运行', { code: 'RUN_ACTIVE', status: 409 });
  }
}

/* -------------------------------------------------------------------- works */

function loadWorksCache() {
  const data = readJsonFile(WORKS_FILE, null);
  if (!data || !Array.isArray(data.works)) return [];
  if (data.source !== (isDemoMode() ? 'demo' : 'real')) return [];
  return data.works;
}

function saveWorksCache(works) {
  writeJsonFile(WORKS_FILE, { source: isDemoMode() ? 'demo' : 'real', savedAt: new Date().toISOString(), works }, 0o600);
}

function loadVideoCache() {
  const data = readJsonFile(VIDEOS_FILE, null);
  if (!data || !Array.isArray(data.videos)) return [];
  if (data.source !== (isDemoMode() ? 'demo' : 'real')) return [];
  return data.videos;
}

function saveVideoCache(videos) {
  writeJsonFile(VIDEOS_FILE, { source: isDemoMode() ? 'demo' : 'real', savedAt: new Date().toISOString(), videos }, 0o600);
}

function buildFreshDemoWorks() {
  const previous = loadWorksCache();
  const previousById = new Map(previous.map((w) => [w.id, w]));
  const works = buildDemoWorks();
  for (const w of works) {
    const old = previousById.get(w.id);
    if (old?.completed) {
      w.completed = true;
      w.status = '已完成';
    }
  }
  saveWorksCache(works);
  return works;
}

async function refreshRealWorks({ preserveQuizzes = true } = {}) {
  ensureLoggedIn();
  const config = loadConfig();
  const previousQuizzes = preserveQuizzes ? loadWorksCache().filter((w) => w.source === 'chapter-quiz') : [];
  const result = await cx.indexWorks({
    maxCourses: config.chaoxing.maxCourses,
    log: (msg) => console.log(`[cx] ${msg}`),
  });
  saveWorksCache([...result.works, ...previousQuizzes]);
  return [...result.works, ...previousQuizzes];
}

function findWork(id) {
  return loadWorksCache().find((w) => String(w.id) === String(id)) || null;
}

/* ------------------------------------------------------------------- runner */

let quizScan = {
  status: 'idle',
  startedAt: null,
  finishedAt: null,
  coursesTotal: 0,
  coursesDone: 0,
  chaptersTotal: 0,
  chaptersDone: 0,
  found: 0,
  current: '',
  error: null,
};

function publicQuizScan() {
  return { ...quizScan };
}

function startChapterQuizScan() {
  if (quizScan.status === 'running') return quizScan;
  if (!isLoggedIn() || isDemoMode()) {
    throw new AppError('章节测验扫描只支持真实学习通账号', { code: 'QUIZ_SCAN_MODE', status: 400 });
  }
  if (runner.isActive()) {
    throw new AppError('运行队列进行中，请等队列结束后再扫描章节测验', { code: 'RUN_ACTIVE', status: 409 });
  }
  quizScan = {
    status: 'running', startedAt: new Date().toISOString(), finishedAt: null,
    coursesTotal: 0, coursesDone: 0, chaptersTotal: 0, chaptersDone: 0,
    found: 0, current: '', error: null,
  };
  scanAllChapterQuizzes().catch((err) => {
    console.error('[quiz-scan]', err?.message || err);
    quizScan.status = 'error';
    quizScan.error = err?.message || '章节测验扫描失败';
    quizScan.finishedAt = new Date().toISOString();
    if (err?.code === 'CX_SESSION_EXPIRED') markSessionExpired();
  });
  return quizScan;
}

async function scanAllChapterQuizzes() {
  const courses = await cx.listCourses();
  quizScan.coursesTotal = courses.length;
  const cache = loadWorksCache();
  const baseWorks = cache.filter((w) => w.source !== 'chapter-quiz');
  const previous = cache.filter((w) => w.source === 'chapter-quiz');
  const collected = new Map(previous.map((w) => [String(w.id), w]));
  const collectedVideos = new Map();
  const persistPartial = () => {
    const quizzes = [...collected.values()].map((w) => {
      const copy = { ...w };
      delete copy.statusUnknown;
      return copy;
    });
    saveWorksCache([...baseWorks, ...quizzes]);
  };
  for (const course of courses) {
    if (!session.realLoggedIn) throw new AppError('学习通登录态已失效，请重新登录', { code: 'CX_SESSION_EXPIRED', status: 401 });
    quizScan.current = course.name || '';
    await cx.scanChapterQuizzes(course, {
      concurrency: 4,
      onlyUnfinished: false,
      onStart: (info) => { quizScan.chaptersTotal += Number(info.targets) || 0; },
      onChapter: (chapter, found, foundVideos) => {
        quizScan.chaptersDone += 1;
        const accent = ['blue', 'violet', 'amber', 'green'][quizScan.coursesDone % 4];
        for (const w of found) {
          const old = collected.get(String(w.id));
          const merged = { ...w };
          const unknown = Boolean(merged.statusUnknown);
          delete merged.statusUnknown;
          if (unknown && old) {
            merged.completed = Boolean(old.completed);
            merged.status = old.status || (old.completed ? '已完成' : '章节测验');
            merged.courseAccent = old.courseAccent || accent;
          } else if (unknown) {
            merged.completed = false;
            merged.status = '章节测验';
          } else {
            merged.courseAccent = accent;
          }
          if (!merged.courseAccent) merged.courseAccent = accent;
          collected.set(String(w.id), merged);
        }
        for (const v of foundVideos || []) collectedVideos.set(String(v.id), { ...v, courseAccent: accent });
        quizScan.found = collected.size;
      },
    });
    quizScan.coursesDone += 1;
    quizScan.found = collected.size;
    persistPartial();
  }
  persistPartial();
  saveVideoCache([...collectedVideos.values()]);
  quizScan.status = 'done';
  quizScan.finishedAt = new Date().toISOString();
  quizScan.current = '';
}

const handlers = {
  getConfig: () => ({ config: loadConfig(), secrets: loadSecrets() }),
  getWork: async (id) => findWork(id),
  prepareWork: async (work) => {
    if (work.source === 'demo') return work;
    if (!session.realLoggedIn) {
      throw new AppError('学习通登录态已失效，请重新登录后再试', {
        code: 'CX_SESSION_EXPIRED',
        status: 401,
        hint: '请到「我的 → 学习通」重新登录。已解出的答案仍保留在题目详情里。',
      });
    }
    if (work.source === 'chapter-quiz') return cx.openChapterQuiz(work, { allowRetest: true });
    return cx.openWork(work);
  },
  saveWork: async (work, { answers }) => {
    if (work.source === 'chapter-quiz') return cx.saveChapterQuizWork(work, { answers });
    return cx.saveWork(work, { answers });
  },
  submitWork: async (work, { answers }) => {
    if (work.source === 'chapter-quiz') return cx.submitChapterQuizWork(work, { answers });
    return cx.submitWork(work, { answers });
  },
  onSubmitted: async (work) => {
    const list = loadWorksCache();
    const target = list.find((w) => String(w.id) === String(work.id));
    if (target) {
      target.completed = true;
      target.status = '已完成';
      if (work.kind) target.kind = work.kind;
      if (work.typeLabel) target.typeLabel = work.typeLabel;
      saveWorksCache(list);
    }
  },
  onPersist: (run) => writeJsonFile(WORK_RUN_FILE, run, 0o600),
  loadRun: () => readJsonFile(WORK_RUN_FILE, null),
};

const runner = new Runner(handlers);

/* -------------------------------------------------------------------- state */

async function buildAIUsageReport() {
  const config = loadConfig();
  const secrets = loadSecrets();
  const report = {
    ok: true,
    keyCount: secrets.apiKey ? 1 : 0,
    hasKey: Boolean(secrets.apiKey),
    provider: config.ai?.provider || 'custom',
    model: config.ai?.model || '',
    usage: getAIUsageSummary(),
    balance: { supported: false, error: '未配置 API Key' },
    platformUsage: {
      available: false,
      reason: 'API Key 只能读取当前余额；平台累计充值和累计/今日消耗需要 DeepSeek 网页登录态。',
    },
  };
  if (!secrets.apiKey) return report;
  const isDeepSeek = config.ai?.provider === 'deepseek' || /deepseek\.com/i.test(String(config.ai?.baseUrl || ''));
  if (!isDeepSeek) {
    report.balance = { supported: false, error: '当前服务商没有统一的余额查询接口' };
    return report;
  }
  try {
    const res = await fetch('https://api.deepseek.com/user/balance', {
      headers: { Authorization: `Bearer ${secrets.apiKey}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(12_000),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`余额接口 HTTP ${res.status}`);
    const data = JSON.parse(text);
    const infos = Array.isArray(data.balance_infos) ? data.balance_infos : [];
    const info = infos.find((x) => x.currency === 'CNY') || infos[0] || {};
    report.balance = {
      supported: true,
      available: data.is_available === true,
      currency: info.currency || 'CNY',
      total: Number(info.total_balance),
      granted: Number(info.granted_balance),
      toppedUp: Number(info.topped_up_balance),
      checkedAt: new Date().toISOString(),
    };
  } catch (err) {
    report.balance = { supported: true, error: err?.name === 'TimeoutError' ? '余额查询超时' : '余额查询失败' };
  }
  return report;
}

let videoRun = {
  status: 'idle', videoId: null, name: '', courseName: '',
  startedAt: null, finishedAt: null, progressSec: 0, durationSec: 0,
  message: '', error: null,
};
let videoStopRequested = false;

function publicVideoRun() {
  return { ...videoRun };
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function verifyVideoPassed(video) {
  const client = new ChaoxingClient({ cookies: session.cookies || [] });
  const courses = await client.listCourses();
  const course = courses.find((c) => String(c.courseId) === String(video.courseId));
  if (!course) return { passed: false, error: '课程未找到' };
  const info = await client.getChapterList(course);
  const chapter = info.chapters.find((c) => String(c.chapterId) === String(video.chapterId));
  if (!chapter) return { passed: false, error: '章节未找到' };
  for (let num = 0; num < 4; num++) {
    let res;
    try { res = await client.fetchChapterCards(chapter, info.params, num); } catch { break; }
    const html = res.text || '';
    const m = html.match(/mArg\s*=\s*(\{[\s\S]*?\});/);
    if (!m) break;
    let data;
    try { data = JSON.parse(m[1]); } catch { break; }
    const att = (data.attachments || []).find((a) => {
      if (String(a.type || '').toLowerCase() !== 'video') return false;
      const prop = a.property && typeof a.property === 'object' ? a.property : {};
      return (video.objectId && String(a.objectId) === String(video.objectId))
        || String(prop.title || prop.name || '').trim() === String(video.name || '').trim();
    });
    if (att) {
      return {
        passed: att.isPassed === true,
        playTimeSec: (Number(att.playTime) || 0) / 1000,
        durationSec: Number(att.attDuration) || 0,
        chapterUnfin: Number(chapter.unfin) || 0,
      };
    }
  }
  return { passed: false, error: '没有在章节卡片里找到该视频' };
}

function startVideoRun(videos) {
  const queue = Array.isArray(videos) ? videos : [videos];
  if (videoRun.status === 'running') {
    throw new AppError('已有视频正在自动完成，请稍候或先停止', { code: 'VIDEO_RUN_ACTIVE', status: 409 });
  }
  if (!session.realLoggedIn) throw new AppError('请先连接学习通账号', { code: 'CX_SESSION_EXPIRED', status: 401 });
  if (!queue.length) throw new AppError('没有可自动完成的视频', { code: 'VIDEO_QUEUE_EMPTY', status: 400 });
  videoStopRequested = false;
  videoRun = {
    status: 'running', mode: queue.length > 1 ? 'batch' : 'single',
    videoId: null, name: '', courseName: '',
    startedAt: new Date().toISOString(), finishedAt: null,
    progressSec: 0, durationSec: 0, message: '准备开始自动看视频…', error: null,
    index: 0, total: queue.length, completedCount: 0, failedCount: 0, failures: [],
  };
  (async () => {
    try {
      for (let i = 0; i < queue.length; i++) {
        if (videoStopRequested) break;
        const video = queue[i];
        videoRun.index = i + 1;
        videoRun.videoId = video.id;
        videoRun.name = video.name || '';
        videoRun.courseName = video.courseName || '';
        videoRun.progressSec = Number(video.progressSec) || 0;
        videoRun.durationSec = Number(video.durationSec) || 0;
        videoRun.message = `正在启动第 ${i + 1}/${queue.length} 节：桌面模式播放视频…`;
        videoRun.error = null;
        try {
          const played = await playVideoInDesktopBrowser({
            video, cookies: session.cookies || [],
            onProgress: (p) => {
              videoRun.progressSec = Number(p.progressSec) || videoRun.progressSec;
              videoRun.durationSec = Number(p.durationSec) || videoRun.durationSec;
              videoRun.message = `第 ${i + 1}/${queue.length} 节：桌面模式播放中，等待视频结束…`;
            },
            shouldStop: () => videoStopRequested,
          });
          videoRun.message = '播放结束，正在核对学习通任务点…';
          let check = null;
          for (let n = 0; n < 8; n++) {
            check = await verifyVideoPassed(video);
            if (check.passed) break;
            await sleep(3000);
          }
          if (!check?.passed) {
            throw new AppError('视频播放完了，但学习通任务点仍未完成', {
              code: 'VIDEO_NOT_PASSED', status: 400,
              hint: '可能是视频内有弹题/验证未完成，或学习通还未收到最终进度。',
            });
          }
          const list = loadVideoCache();
          const target = list.find((v) => String(v.id) === String(video.id));
          if (target) {
            target.isPassed = true;
            target.progressSec = Number(check.durationSec) || Number(played.duration) || target.durationSec || target.progressSec;
            target.checkedAt = new Date().toISOString();
            saveVideoCache(list);
          }
          videoRun.progressSec = Number(check.durationSec) || videoRun.durationSec;
          videoRun.durationSec = Number(check.durationSec) || videoRun.durationSec;
          videoRun.completedCount += 1;
          videoRun.message = queue.length > 1 ? '这一节学习通已确认完成，自动进入下一节…' : '学习通任务点已完成';
        } catch (err) {
          if (videoStopRequested) break;
          videoRun.failedCount += 1;
          videoRun.failures.push({
            id: video.id, name: video.name || '', courseName: video.courseName || '',
            error: err?.message || String(err),
          });
          videoRun.error = null;
          videoRun.message = `第 ${i + 1}/${queue.length} 节未完成，自动继续下一节…`;
        }
      }
      if (videoStopRequested) {
        videoRun.status = 'stopped';
        videoRun.message = `已停止，成功 ${videoRun.completedCount} 节，失败 ${videoRun.failedCount} 节`;
      } else if (videoRun.failedCount > 0 && videoRun.completedCount === 0) {
        videoRun.status = 'error';
        videoRun.error = videoRun.failures[0]?.error || '视频自动完成失败';
        videoRun.message = `自动结束：全部 ${videoRun.failedCount} 节失败`;
      } else {
        videoRun.status = 'done';
        videoRun.message = videoRun.failedCount
          ? `自动结束：成功 ${videoRun.completedCount} 节，失败 ${videoRun.failedCount} 节`
          : `自动完成：共 ${videoRun.completedCount} 节`;
      }
    } catch (err) {
      videoRun.status = videoStopRequested ? 'stopped' : 'error';
      videoRun.error = err?.message || String(err);
      videoRun.message = err?.hint || err?.message || '视频自动完成失败';
    } finally {
      videoRun.finishedAt = new Date().toISOString();
      videoRun.progressSec = Math.min(videoRun.progressSec, videoRun.durationSec || videoRun.progressSec);
    }
  })();
  return videoRun;
}

function statePayload(extra = {}) {
  const config = loadConfig();
  const secrets = loadSecrets();
  const works = isLoggedIn() ? loadWorksCache() : [];
  return {
    ok: true,
    version: VERSION,
    config: publicConfig(config, secrets),
    session: {
      loggedIn: isLoggedIn(),
      mode: config.chaoxing.demo ? 'demo' : 'real',
      demoLoggedIn: Boolean(session.demoLoggedIn),
      realLoggedIn: Boolean(session.realLoggedIn),
    },
    works: works.map((work) => publicWork(work)),
    videos: isLoggedIn() ? loadVideoCache() : [],
    run: runner.getRun(),
    quizScan: publicQuizScan(),
    videoRun: publicVideoRun(),
    ...extra,
  };
}

function markSessionExpired() {
  session.realLoggedIn = false;
  session.cookies = [];
  session.uid = '';
  saveSession();
  cx = makeClient([]);
}

/* ------------------------------------------------------------------- routes */

async function handleApi(req, res, url) {
  const method = req.method || 'GET';
  const p = url.pathname;

  // The local API is same-origin. /api/video/answer is the only intentional cross-origin route
  // (used by the Chaoxing video helper) and has its own origin check.
  if (p !== '/api/video/answer') {
    if (String(req.headers['sec-fetch-site'] || '').toLowerCase() === 'cross-site') {
      throw new AppError('拒绝跨站请求', { code: 'CROSS_SITE_REQUEST', status: 403 });
    }
    const origin = req.headers.origin;
    if (origin) {
      let sameOrigin = false;
      try { sameOrigin = new URL(origin).host === String(req.headers.host || ''); } catch {}
      if (!sameOrigin) throw new AppError('拒绝跨站请求', { code: 'CROSS_SITE_REQUEST', status: 403 });
    }
  }

  if (p === '/api/video/answer') {
    setVideoCors(req, res);
    if (method === 'OPTIONS') {
      res.writeHead(204);
      return res.end();
    }
    if (method !== 'POST') {
      throw new AppError('请求方法不支持', { code: 'METHOD', status: 405 });
    }
    const origin = String(req.headers.origin || '');
    const localBridge = String(req.headers['x-hm-video'] || '') === '1';
    if (origin && !videoOriginAllowed(origin) && !localBridge) {
      throw new AppError('来源不允许访问本机答题接口', { code: 'ORIGIN', status: 403 });
    }
    const body = await readBody(req);
    const result = await answerVideoQuiz(body);
    return sendJson(res, 200, result);
  }

  if (method === 'GET' && p === '/api/health') {
    return sendJson(res, 200, { ok: true, version: VERSION });
  }

  if (method === 'GET' && p === '/api/state') {
    return sendJson(res, 200, statePayload());
  }

  if (method === 'POST' && p === '/api/settings') {
    const body = await readBody(req);
    if (body?.chaoxing && typeof body.chaoxing === 'object') delete body.chaoxing.demo;
    updateConfig(body);
    return sendJson(res, 200, statePayload());
  }

  if (method === 'GET' && p === '/api/ai/usage') {
    return sendJson(res, 200, await buildAIUsageReport());
  }

  if (method === 'POST' && p === '/api/ai/test') {
    const body = await readBody(req);
    const config = loadConfig();
    const secrets = loadSecrets();
    const apiKey = String(body.apiKey || '').trim() || secrets.apiKey;
    const baseUrl = String(body.baseUrl || '').trim() || config.ai.baseUrl;
    const model = String(body.model || '').trim() || config.ai.model;
    const result = await testAIConnection({ baseUrl, apiKey, model, timeoutMs: 45_000 });
    return sendJson(res, 200, { ok: true, ...result });
  }

  if (method === 'POST' && p === '/api/login') {
    ensureNotRunning();
    const body = await readBody(req);

    if (body.demo === true) {
      if (quizScan.status === 'running') throw new AppError('章节测验扫描进行中，请稍候再切换账号', { code: 'QUIZ_SCAN_ACTIVE', status: 409 });
      quizScan = { status: 'idle', startedAt: null, finishedAt: null, coursesTotal: 0, coursesDone: 0, chaptersTotal: 0, chaptersDone: 0, found: 0, current: '', error: null };
      const config = loadConfig();
      config.chaoxing.demo = true;
      saveConfig(config);
      session.demoLoggedIn = true;
      saveSession();
      const works = buildFreshDemoWorks();
      return sendJson(res, 200, statePayload({ message: '已进入演示模式，作业数据均为示例。', works: works.map((w) => publicWork(w)) }));
    }

    const currentConfig = loadConfig();
    const secrets = loadSecrets();
    const username = String(body.username || currentConfig.chaoxing.username || '').trim();
    const password = String(body.password || secrets.password || '');
    if (!username || !password) {
      throw new AppError('请填写学习通账号和密码', { code: 'MISSING_CREDENTIALS', status: 400 });
    }

    const tempClient = new ChaoxingClient({ cookies: [] });
    const loginResult = await tempClient.login(username, password);

    const config = loadConfig();
    config.chaoxing.demo = false;
    config.chaoxing.username = username;
    saveConfig(config);
    saveSecrets({ ...secrets, password });

    cx = new ChaoxingClient({ cookies: tempClient.cookies(), onChange: persistCookies });
    session.realLoggedIn = true;
    session.uid = loginResult.uid || tempClient.uid();
    session.cookies = tempClient.cookies();
    saveSession();
    quizScan = { status: 'idle', startedAt: null, finishedAt: null, coursesTotal: 0, coursesDone: 0, chaptersTotal: 0, chaptersDone: 0, found: 0, current: '', error: null };
    writeJsonFile(WORKS_FILE, { source: 'real', savedAt: new Date().toISOString(), works: [] }, 0o600);

    let warning = '';
    try {
      await refreshRealWorks();
    } catch (err) {
      warning = `登录成功，但读取作业列表失败：${err.message}`;
    }
    return sendJson(res, 200, statePayload({ message: '学习通连接成功。', ...(warning ? { warning } : {}) }));
  }

  if (method === 'POST' && p === '/api/logout') {
    ensureNotRunning();
    if (quizScan.status === 'running') throw new AppError('章节测验扫描进行中，请稍候再退出账号', { code: 'QUIZ_SCAN_ACTIVE', status: 409 });
    session.demoLoggedIn = false;
    session.realLoggedIn = false;
    session.cookies = [];
    session.uid = '';
    saveSession();
    cx = makeClient([]);
    writeJsonFile(WORKS_FILE, { source: null, savedAt: null, works: [] }, 0o600);
    return sendJson(res, 200, statePayload({ message: '已退出当前账号，本机保存的作业缓存已清除。' }));
  }

  if (method === 'POST' && p === '/api/works/refresh') {
    ensureNotRunning();
    ensureLoggedIn();
    if (isDemoMode()) {
      const works = buildFreshDemoWorks();
      return sendJson(res, 200, { ok: true, works: works.map((w) => publicWork(w)), run: runner.getRun() });
    }
    const works = await refreshRealWorks();
    return sendJson(res, 200, { ok: true, works: works.map((w) => publicWork(w)), run: runner.getRun() });
  }

  if (method === 'POST' && p === '/api/works/open') {
    ensureLoggedIn();
    const body = await readBody(req);
    const work = findWork(body.id);
    if (!work) throw new AppError('找不到这项作业，请刷新列表', { code: 'WORK_NOT_FOUND', status: 404 });
    if (work.source === 'demo') {
      return sendJson(res, 200, { ok: true, work: publicWork(work, { withQuestions: true }), run: runner.getRun() });
    }
    const opened = work.source === 'chapter-quiz' ? await cx.openChapterQuiz(work) : await cx.openWork(work);
    return sendJson(res, 200, { ok: true, work: publicWork(opened, { withQuestions: true }), run: runner.getRun() });
  }

  if (method === 'POST' && p === '/api/videos/play') {
    ensureLoggedIn();
    if (isDemoMode()) throw new AppError('视频自动完成只支持真实学习通账号', { code: 'VIDEO_MODE', status: 400 });
    const body = await readBody(req);
    const cache = loadVideoCache();
    let queue = [];
    if (body.all === true) {
      queue = cache.filter((v) => v.isPassed !== true).sort((a, b) => (Number(a.durationSec) || 0) - (Number(b.durationSec) || 0));
    } else if (Array.isArray(body.videoIds)) {
      const byId = new Map(cache.map((v) => [String(v.id), v]));
      queue = body.videoIds.map((id) => byId.get(String(id))).filter(Boolean);
    } else {
      const video = cache.find((v) => String(v.id) === String(body.videoId || body.id || ''));
      if (!video) throw new AppError('找不到这项视频任务，请先刷新视频列表', { code: 'VIDEO_NOT_FOUND', status: 404 });
      queue = [video];
    }
    if (!queue.length) throw new AppError('没有可自动完成的视频，视频任务可能都已完成', { code: 'VIDEO_QUEUE_EMPTY', status: 400 });
    startVideoRun(queue);
    return sendJson(res, 202, statePayload({ message: body.all === true ? '已开始自动看视频，看完一节会自动下一节' : '已开始自动完成视频' }));
  }

  if (method === 'POST' && p === '/api/videos/stop') {
    videoStopRequested = true;
    if (videoRun.status === 'running') videoRun.message = '正在停止视频…';
    return sendJson(res, 200, statePayload({ message: '已请求停止视频' }));
  }

  if (method === 'POST' && p === '/api/works/chapter-quizzes') {
    startChapterQuizScan();
    return sendJson(res, 202, statePayload());
  }

  if (method === 'POST' && p === '/api/run') {
    if (quizScan.status === 'running') {
      throw new AppError('章节测验扫描进行中，请扫描结束后再开始运行队列', { code: 'QUIZ_SCAN_ACTIVE', status: 409 });
    }
    const body = await readBody(req);
    const requested = body.workIds || body.ids || [];
    const todoIds = [];
    for (const id of requested) {
      const w = findWork(id);
      if (!w) continue;
      if (w.completed) continue;
      todoIds.push(id);
    }
    if (!todoIds.length) {
      throw new AppError('选中的作业都已经完成，无需再运行', { code: 'NO_TODO_WORK', status: 400 });
    }
    const run = await runner.start(todoIds);
    return sendJson(res, 200, { ok: true, run });
  }

  if (method === 'POST' && p === '/api/run/pause') {
    return sendJson(res, 200, { ok: true, run: runner.pause() });
  }

  if (method === 'POST' && p === '/api/run/resume') {
    return sendJson(res, 200, { ok: true, run: runner.resume() });
  }

  if (method === 'POST' && p === '/api/run/stop') {
    return sendJson(res, 200, { ok: true, run: runner.stop() });
  }

  if (method === 'POST' && p === '/api/run/confirm') {
    const body = await readBody(req);
    const result = await runner.confirm(body.taskId, body.decision);
    return sendJson(res, 200, { ok: true, ...result });
  }

  if (method === 'POST' && p === '/api/run/reset') {
    ensureNotRunning();
    return sendJson(res, 200, { ok: true, run: runner.reset() });
  }

  if (method === 'POST' && p === '/api/privacy/clear') {
    ensureNotRunning();
    if (quizScan.status === 'running') throw new AppError('章节测验扫描进行中，请稍候再清除数据', { code: 'QUIZ_SCAN_ACTIVE', status: 409 });
    runner.reset();
    resetLocalData();
    session = emptySession();
    cx = makeClient([]);
    return sendJson(res, 200, statePayload({ message: '本机保存的全部数据已清除。' }));
  }

  throw new AppError('接口不存在', { code: 'NOT_FOUND', status: 404 });
}

/* ------------------------------------------------------------------- static */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

function serveStatic(req, res, url) {
  const method = req.method || 'GET';
  if (method !== 'GET' && method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    return res.end('Method Not Allowed');
  }
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400);
    return res.end('Bad Request');
  }
  if (pathname === '/') pathname = '/index.html';
  const filePath = path.resolve(PUBLIC_DIR, `.${pathname}`);
  if (filePath !== PUBLIC_DIR && !filePath.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  let stat;
  try { stat = fs.statSync(filePath); } catch { stat = null; }
  if (!stat || !stat.isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end('<h1>404</h1><p>页面不存在。</p>');
  }
  const ext = path.extname(filePath).toLowerCase();
  const noCache = ext === '.html' || ext === '.webmanifest' || path.basename(filePath) === 'sw.js';
  const headers = {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': noCache ? 'no-cache, no-store, must-revalidate' : 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'Permissions-Policy': 'microphone=(), camera=(), geolocation=()',
  };
  res.writeHead(200, headers);
  if (method === 'HEAD') return res.end();
  fs.createReadStream(filePath).pipe(res);
}

/* ------------------------------------------------------------------- server */

const server = http.createServer((req, res) => {
  let url;
  try {
    url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
  } catch {
    res.writeHead(400);
    return res.end('Bad Request');
  }
  if (url.pathname.startsWith('/api/')) {
    handleApi(req, res, url)
      .catch((err) => {
        if (err?.code === 'CX_SESSION_EXPIRED' && !runner.isActive()) markSessionExpired();
        if (!res.headersSent) sendError(res, err);
        else try { res.end(); } catch {}
      });
    return;
  }
  serveStatic(req, res, url);
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`端口 ${PORT} 已被占用。请关闭占用该端口的程序，或用 PORT=其他端口 npm start 启动。`);
  } else {
    console.error('服务启动失败：', err.message);
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  const localUrl = `http://127.0.0.1:${PORT}/`;
  try {
    writeJsonFile(path.join(DATA_DIR, 'server.json'), {
      pid: process.pid,
      host: HOST,
      port: PORT,
      url: localUrl,
      startedAt: new Date().toISOString(),
      version: VERSION,
    }, 0o600);
  } catch {}
  console.log(`\n  作业助手 · 手机版 已启动`);
  console.log(`  本机地址：${localUrl}`);
  if (HOST === '0.0.0.0') console.log(`  同一 Wi-Fi 下的设备可用电脑/服务器的局域网 IP 访问端口 ${PORT}`);
  console.log(`  数据目录：${DATA_DIR}`);
  console.log(`  按 Ctrl+C 停止服务\n`);
});

function shutdown() {
  console.log('\n正在停止服务…');
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1200).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('unhandledRejection', (err) => console.error('[unhandled]', err));

export { server, runner };
