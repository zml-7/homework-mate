import { AppError, chatEndpoint, normalizeBaseUrl, sleep } from './util.mjs';
import { recordAIUsage } from './ai-usage.mjs';

const OBJECTIVE_TYPES = new Set(['single', 'multi', 'judge', 'blank']);

function typeName(type) {
  return { single: '单选题', multi: '多选题', judge: '判断题', blank: '填空题', short: '主观题' }[type] || '题目';
}

export function buildMessages(work) {
  const questions = (work.questions || []).map((q) => {
    const item = {
      id: String(q.id || q.qid),
      type: q.type,
      typeName: q.typeName || typeName(q.type),
      stem: q.stem,
    };
    if (q.options?.length) item.options = q.options.map((o) => ({ key: o.key, text: o.text }));
    if (q.type === 'blank') item.blankCount = q.blankCount || 1;
    if (q.hasImage) item.note = '题干包含图片；仅在文字信息不足时标记 needsMaterial';
    return item;
  });

  const system = [
    '你是一名认真、严谨的大学课程学习助手，帮助学生完成课程作业。',
    '请根据题目给出的信息独立作答；不要编造题目没有提供的材料、数据或引用。',
    '只输出一个合法的 JSON 对象，不要输出 Markdown 代码围栏、解释段落或额外文字。',
    'JSON 结构必须是：',
    '{"needsMaterial":boolean,"note":"","answers":[{"id":"题目id","answer":...,"explanation":"简洁解析","confidence":0到1的数字}]}',
    '作答格式要求：',
    '- 单选题 answer 为单个大写选项字母，如 "B"。',
    '- 多选题 answer 为按字母顺序排列的大写字母串，如 "BCD"。',
    '- 判断题 answer 只能为 "对" 或 "错"。',
    '- 填空题 answer 为字符串数组，长度等于 blankCount，按空的顺序填写，不带“第1空”等前缀。',
    '- 简答题、论述题、翻译题、写作题、编程题 answer 为完整答案字符串；编程题可使用 Markdown 代码块。',
    '- 每个题目都必须给出一个 id 对应的答案；若题目信息不足以作答，把 needsMaterial 设为 true 并在 note 中说明。',
    '- explanation 使用中文，简明说明关键步骤或依据；主观题说明写作思路即可。',
  ].join('\n');

  const user = [
    `课程：${work.courseName || '未命名课程'}`,
    `作业：${work.name || '未命名作业'}`,
    `题型：${work.typeLabel || '综合题'}`,
    '',
    '题目列表（JSON）：',
    JSON.stringify({ questions }, null, 2),
    '',
    '请逐题作答，并严格按前述 JSON 结构返回结果。',
  ].join('\n');

  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

function friendlyHttpError(status, body) {
  const short = String(body || '').replace(/\s+/g, ' ').slice(0, 220);
  if (status === 401 || status === 403) {
    return new AppError('AI 接口鉴权失败，API Key 可能无效', {
      code: 'AI_AUTH',
      status: 400,
      hint: '请到「我的 → AI 引擎」重新填写 API Key，并确认它属于当前接口地址。',
    });
  }
  if (status === 402) {
    return new AppError('AI 账户余额不足', {
      code: 'AI_BALANCE',
      status: 400,
      hint: '请到模型服务商控制台充值后重试。',
    });
  }
  if (status === 429) {
    return new AppError('AI 接口请求过于频繁或额度已用尽', {
      code: 'AI_RATE_LIMIT',
      status: 400,
      hint: '稍等片刻再试，或到服务商控制台查看额度与并发限制。',
    });
  }
  if (status === 404) {
    return new AppError('AI 接口地址或模型名有误', {
      code: 'AI_NOT_FOUND',
      status: 400,
      hint: 'DeepSeek 接口地址一般为 https://api.deepseek.com，模型为 deepseek-chat。',
    });
  }
  return new AppError(`AI 接口返回错误（HTTP ${status}）`, {
    code: 'AI_HTTP',
    status: 400,
    hint: short ? `接口返回：${short}` : '请检查接口地址、模型名与网络连接。',
  });
}

export async function callChat({
  baseUrl,
  apiKey,
  model,
  messages,
  temperature = 0.2,
  maxTokens = 4096,
  timeoutMs = 120000,
  fetchImpl = fetch,
  category = 'other',
}) {
  const endpoint = chatEndpoint(baseUrl);
  if (!endpoint) throw new AppError('尚未配置 AI 接口地址', { code: 'AI_CONFIG', status: 400 });
  if (!apiKey) {
    throw new AppError('尚未配置 AI API Key', {
      code: 'NO_AI_KEY',
      status: 400,
      hint: '请到「我的 → AI 引擎」填写 API Key；演示模式不需要 Key。',
    });
  }
  if (!model) throw new AppError('尚未配置模型名称', { code: 'AI_CONFIG', status: 400 });

  let res;
  try {
    res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
      },
      body: JSON.stringify({
        model,
        messages,
        temperature,
        max_tokens: maxTokens,
        stream: false,
      }),
      signal: AbortSignal.timeout(Math.max(10_000, Number(timeoutMs) || 120000)),
    });
  } catch (err) {
    const name = err?.name || '';
    if (name === 'TimeoutError' || name === 'AbortError') {
      throw new AppError('AI 接口响应超时', {
        code: 'AI_TIMEOUT',
        status: 504,
        hint: '检查网络连接，或在「我的 → 运行策略」中调大单项超时时间。',
      });
    }
    throw new AppError('无法连接 AI 接口', {
      code: 'AI_NETWORK',
      status: 502,
      hint: '请检查手机网络、接口地址是否可访问，或代理设置。',
    });
  }

  const text = await res.text().catch(() => '');
  if (!res.ok) throw friendlyHttpError(res.status, text);
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new AppError('AI 接口返回了非 JSON 内容', {
      code: 'AI_BAD_RESPONSE',
      status: 502,
      hint: `接口地址可能填写有误。返回片段：${text.slice(0, 160)}`,
    });
  }
  if (data?.error) {
    const msg = typeof data.error === 'string' ? data.error : data.error.message || JSON.stringify(data.error);
    throw new AppError(`AI 接口报错：${String(msg).slice(0, 180)}`, { code: 'AI_ERROR', status: 400 });
  }
  try { recordAIUsage({ model, baseUrl, usage: data?.usage || null, category }); } catch {}
  const content = data?.choices?.[0]?.message?.content;
  if (Array.isArray(content)) {
    return content.map((part) => (typeof part === 'string' ? part : part?.text || '')).join('');
  }
  if (typeof content !== 'string' || !content.trim()) {
    throw new AppError('AI 接口没有返回有效内容', { code: 'AI_EMPTY', status: 502 });
  }
  return content;
}

function findBalancedObject(text, start) {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return '';
}

export function extractJson(text) {
  const raw = String(text || '').trim();
  if (!raw) throw new AppError('AI 返回内容为空', { code: 'AI_PARSE', status: 502 });
  const tryParse = (s) => {
    try { return JSON.parse(s); } catch { return null; }
  };
  const direct = tryParse(raw);
  if (direct && typeof direct === 'object') return direct;

  const unfenced = raw.replace(/^```(?:json|JSON)?\s*/i, '').replace(/\s*```$/i, '').trim();
  const fromFence = tryParse(unfenced);
  if (fromFence && typeof fromFence === 'object') return fromFence;

  for (let i = 0; i < raw.length; i++) {
    if (raw[i] !== '{') continue;
    const candidate = findBalancedObject(raw, i);
    if (!candidate) continue;
    const parsed = tryParse(candidate);
    if (parsed && typeof parsed === 'object' && Array.isArray(parsed.answers)) return parsed;
  }
  throw new AppError('AI 返回的结果不是可解析的 JSON', {
    code: 'AI_PARSE',
    status: 502,
    hint: '模型输出格式不符合要求，可重试，或在「我的」中更换模型。',
  });
}

export function normalizeJudge(value) {
  const s = String(value ?? '').trim().toLowerCase();
  if (['对', '正确', '√', '✓', 'true', 't', 'yes', 'y', '1', '是'].includes(s)) return '对';
  if (['错', '错误', '×', '✗', 'x', 'false', 'f', 'no', 'n', '0', '否'].includes(s)) return '错';
  return null;
}

function normalizeSingle(answer, question) {
  const keys = (question.options || []).map((o) => String(o.key).toUpperCase());
  let s = String(answer ?? '').trim().toUpperCase();
  if (keys.includes(s)) return s;
  const leading = s.match(/^([A-Z])(?:[.、．:：\s]|$)/);
  if (leading && keys.includes(leading[1])) return leading[1];
  const cleaned = s.replace(/[^A-Z]/g, '');
  if (cleaned.length === 1 && keys.includes(cleaned)) return cleaned;
  const byText = (question.options || []).find((o) => String(o.text).trim().toLowerCase() === String(answer ?? '').trim().toLowerCase());
  if (byText) return String(byText.key).toUpperCase();
  return null;
}

function normalizeMulti(answer, question) {
  const keys = (question.options || []).map((o) => String(o.key).toUpperCase());
  let s = Array.isArray(answer) ? answer.join('') : String(answer ?? '');
  s = s.toUpperCase().replace(/[^A-Z]/g, '');
  const letters = [...new Set(s.split(''))].filter((ch) => keys.includes(ch)).sort();
  if (!letters.length) return null;
  return letters.join('');
}

function normalizeBlank(answer, question) {
  const count = Math.max(1, Number(question.blankCount) || 1);
  let list;
  if (Array.isArray(answer)) list = answer.map((v) => String(v ?? '').trim());
  else if (typeof answer === 'string') {
    const s = answer.trim();
    if (count === 1) list = [s];
    else {
      const sep = s.includes('\n') ? /\n+/ : s.includes('|') || s.includes('｜') ? /[|｜]/ : /；|;/;
      list = s.split(sep).map((v) => v.trim()).filter(Boolean);
    }
  } else if (answer != null) list = [String(answer).trim()];
  else list = [];
  while (list.length < count) list.push('');
  return list.slice(0, count);
}

export function normalizeAnswerValue(question, value) {
  switch (question.type) {
    case 'single': return normalizeSingle(value, question);
    case 'multi': return normalizeMulti(value, question);
    case 'judge': return normalizeJudge(value);
    case 'blank': return normalizeBlank(value, question);
    case 'short':
    case 'other': {
      if (typeof value === 'string') return value.trim();
      if (value && typeof value === 'object') {
        const v = value.text ?? value.content ?? value.answer;
        if (typeof v === 'string') return v.trim();
      }
      return value == null ? '' : String(value).trim();
    }
    default: return value == null ? '' : String(value).trim();
  }
}

export function validateSolution(parsed, questions) {
  const rawAnswers = parsed?.answers;
  const byId = new Map();
  if (Array.isArray(rawAnswers)) {
    for (const item of rawAnswers) {
      if (!item || typeof item !== 'object') continue;
      byId.set(String(item.id ?? item.qid ?? item.questionId ?? ''), item);
    }
  } else if (rawAnswers && typeof rawAnswers === 'object') {
    for (const [id, value] of Object.entries(rawAnswers)) {
      byId.set(String(id), value && typeof value === 'object' ? value : { answer: value });
    }
  }

  let missing = 0;
  const answers = (questions || []).map((question) => {
    const id = String(question.id || question.qid);
    const entry = byId.get(id);
    let rawValue;
    let explanation = '';
    let confidence = null;
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
      rawValue = entry.answer ?? entry.value ?? entry.content;
      explanation = String(entry.explanation || entry.analysis || '').trim();
      if (Number.isFinite(Number(entry.confidence))) confidence = Math.min(1, Math.max(0, Number(entry.confidence)));
    } else {
      rawValue = entry;
    }
    const value = normalizeAnswerValue(question, rawValue);
    const empty = question.type === 'blank'
      ? !Array.isArray(value) || value.some((v) => !String(v).trim())
      : value == null || value === '';
    if (empty) missing++;
    return {
      id,
      type: question.type,
      answer: value,
      explanation,
      confidence,
      changed: false,
      missing: empty,
    };
  });

  const needsMaterial = Boolean(parsed?.needsMaterial) || missing > 0;
  let note = String(parsed?.note || '').trim();
  if (missing > 0 && !note) note = `有 ${missing} 道题未得到有效答案`;
  return { answers, needsMaterial, note, missing };
}

function hashSeed(text) {
  let h = 2166136261;
  for (const ch of String(text)) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seededRandom(seed) {
  let s = seed || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeWrongAnswer(answer, question, rand) {
  if (question.type === 'single') {
    const keys = (question.options || []).map((o) => String(o.key).toUpperCase());
    const wrong = keys.filter((k) => k !== answer);
    if (!wrong.length) return answer;
    return wrong[Math.floor(rand() * wrong.length)];
  }
  if (question.type === 'multi') {
    const keys = (question.options || []).map((o) => String(o.key).toUpperCase());
    const correct = new Set(String(answer || '').split(''));
    const wrongCandidates = keys.filter((k) => !correct.has(k));
    if (wrongCandidates.length) {
      const add = wrongCandidates[Math.floor(rand() * wrongCandidates.length)];
      return [...correct, add].sort().join('');
    }
    const arr = [...correct];
    if (arr.length > 1) return arr.slice(1).join('');
    return answer;
  }
  if (question.type === 'judge') return answer === '对' ? '错' : '对';
  if (question.type === 'blank') {
    const list = Array.isArray(answer) ? answer : [String(answer ?? '')];
    return list.map((v) => {
      const s = String(v);
      if (/^-?\d+(\.\d+)?$/.test(s)) return String(Number(s) + 1);
      if (/^[A-Za-z]+$/.test(s)) return s.length > 1 ? s.slice(0, -1) + (s.endsWith('s') ? 'z' : 's') : 'x';
      return s ? `${s}（待核对）` : '待核对';
    });
  }
  return answer;
}

/**
 * 目标正确率：只对客观题按比例近似调整。返回新数组与修改数量。
 */
export function applyAccuracyTarget(answers, targetAccuracy, seedText = '') {
  const target = Number(targetAccuracy);
  const out = (answers || []).map((a) => ({ ...a, answer: Array.isArray(a.answer) ? [...a.answer] : a.answer }));
  if (!(target < 99)) return { answers: out, changedCount: 0, target: 99 };
  const objective = out.filter((a) => OBJECTIVE_TYPES.has(a.type) && !a.missing);
  if (!objective.length) return { answers: out, changedCount: 0, target };
  const wantWrong = Math.round(objective.length * (1 - target / 100));
  if (wantWrong <= 0) return { answers: out, changedCount: 0, target };
  const rand = seededRandom(hashSeed(seedText || 'homework-mate'));
  const pool = [...objective];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const picked = pool.slice(0, Math.min(wantWrong, pool.length));
  const pickedIds = new Set(picked.map((a) => a.id));
  let changedCount = 0;
  for (const a of out) {
    if (!pickedIds.has(a.id)) continue;
    const q = { type: a.type };
    // 题库需要选项才能生成合理干扰项；调用方会把题目选项放进 a.options。
    const wrong = makeWrongAnswer(a.answer, { ...q, options: a.options, blankCount: a.blankCount }, rand);
    if (JSON.stringify(wrong) !== JSON.stringify(a.answer)) {
      a.originalAnswer = Array.isArray(a.answer) ? [...a.answer] : a.answer;
      a.answer = wrong;
      a.changed = true;
      changedCount++;
    }
  }
  return { answers: out, changedCount, target };
}

function attachMeta(answers, questions) {
  const qMap = new Map((questions || []).map((q) => [String(q.id || q.qid), q]));
  return answers.map((a) => {
    const q = qMap.get(String(a.id));
    return { ...a, options: q?.options || [], blankCount: q?.blankCount || 0 };
  });
}

function mergeVotes(results, questions) {
  const valid = results.filter(Boolean);
  if (!valid.length) throw new AppError('AI 多次作答均未返回有效结果', { code: 'AI_PARSE', status: 502 });
  if (valid.length === 1) return { answers: valid[0].answers, needsMaterial: valid[0].needsMaterial, note: valid[0].note, conflicts: [] };

  const conflicts = [];
  const merged = [];
  for (const question of questions || []) {
    const id = String(question.id || question.qid);
    const candidates = valid.map((r) => r.answers.find((a) => a.id === id)).filter(Boolean);
    if (!candidates.length) {
      merged.push({ id, type: question.type, answer: null, explanation: '', confidence: null, changed: false, missing: true });
      continue;
    }
    if (!OBJECTIVE_TYPES.has(question.type)) {
      merged.push({ ...candidates[0] });
      continue;
    }
    const counts = new Map();
    for (const c of candidates) {
      const key = JSON.stringify(c.answer);
      const slot = counts.get(key) || { count: 0, sample: c };
      slot.count++;
      counts.set(key, slot);
    }
    const ranked = [...counts.values()].sort((a, b) => b.count - a.count);
    const top = ranked[0];
    if (top.count >= 2 || candidates.length < 3) {
      const chosen = { ...top.sample };
      if (top.count === 1 && candidates.length >= 3) {
        conflicts.push(id);
        chosen.explanation = `${chosen.explanation || ''}${chosen.explanation ? ' ' : ''}（三次结果不一致，已采用第一次作答，请重点核对。）`;
      }
      merged.push(chosen);
    } else {
      conflicts.push(id);
      const chosen = { ...ranked[0].sample };
      chosen.explanation = `${chosen.explanation || ''}${chosen.explanation ? ' ' : ''}（三次结果互不相同，已采用出现次数较多的一个，请重点核对。）`;
      merged.push(chosen);
    }
  }
  const missing = merged.filter((a) => a.missing).length;
  const notes = valid.map((r) => r.note).filter(Boolean);
  return {
    answers: merged,
    needsMaterial: valid.some((r) => r.needsMaterial) || missing > 0,
    note: notes[0] || (missing ? `有 ${missing} 道题未得到有效答案` : ''),
    conflicts,
  };
}

export async function solveWithAI({ work, ai, run, secrets, log = () => {} }) {
  if (!secrets?.apiKey) {
    throw new AppError('尚未配置 AI API Key', {
      code: 'NO_AI_KEY',
      status: 400,
      hint: '请到「我的 → AI 引擎」填写 API Key；或者切换到演示模式体验完整流程。',
    });
  }
  const questions = work.questions || [];
  const objectiveCount = questions.filter((q) => OBJECTIVE_TYPES.has(q.type)).length;
  const voteTimes = run?.highAccuracy && Number(run.targetAccuracy) === 99 && objectiveCount > 0 ? 3 : 1;
  const messages = buildMessages(work);
  const timeoutMs = Math.max(20_000, Number(run?.timeoutSec || 120) * 1000);
  const results = [];
  let lastError = null;

  for (let i = 0; i < voteTimes; i++) {
    try {
      if (voteTimes > 1) log(`高正确率模式：第 ${i + 1}/${voteTimes} 次作答…`);
      const content = await callChat({
        baseUrl: ai.baseUrl,
        apiKey: secrets.apiKey,
        model: ai.model,
        messages,
        temperature: voteTimes > 1 ? 0.6 : 0.2,
        maxTokens: 4096,
        timeoutMs,
        category: 'work',
      });
      const parsed = extractJson(content);
      const valid = validateSolution(parsed, questions);
      results.push(valid);
      if (voteTimes > 1) log(`第 ${i + 1} 次作答完成（${valid.missing ? `缺 ${valid.missing} 题` : '完整'}）`);
    } catch (err) {
      lastError = err;
      if (voteTimes > 1) log(`第 ${i + 1} 次作答失败：${err.message}`, 'warn');
    }
  }
  if (!results.length) throw lastError || new AppError('AI 作答失败', { code: 'AI_FAILED', status: 502 });

  let merged;
  if (results.length >= 2) {
    merged = mergeVotes(results, questions);
    if (merged.conflicts.length) log(`有 ${merged.conflicts.length} 道题三次结果不一致，已标注请核对`, 'warn');
  } else {
    merged = results[0];
  }

  const withMeta = attachMeta(merged.answers, questions);
  const adjusted = applyAccuracyTarget(withMeta, run?.targetAccuracy ?? 99, `${work.id}:${Date.now()}`);
  const clean = adjusted.answers.map(({ options, blankCount, ...rest }) => rest);
  return {
    answers: clean,
    needsMaterial: merged.needsMaterial,
    note: merged.note,
    changedCount: adjusted.changedCount,
    votes: results.length,
    conflicts: merged.conflicts || [],
  };
}

export async function solveDemo({ work, run, log = () => {} }) {
  const questions = work.questions || [];
  const objectiveCount = questions.filter((q) => OBJECTIVE_TYPES.has(q.type)).length;
  if (run?.highAccuracy && Number(run.targetAccuracy) === 99 && objectiveCount > 0) {
    log('演示模式：跳过 3 次模型投票（真实模式会对客观题进行三次作答取多数）');
  }
  const answers = questions.map((question) => {
    const sol = question.solution || {};
    return {
      id: String(question.id || question.qid),
      type: question.type,
      answer: Array.isArray(sol.answer) ? [...sol.answer] : sol.answer,
      explanation: sol.explanation || '',
      confidence: sol.confidence ?? 0.95,
      changed: false,
    };
  });
  const withMeta = attachMeta(answers, questions);
  const adjusted = applyAccuracyTarget(withMeta, run?.targetAccuracy ?? 99, `${work.id}:${Date.now()}`);
  const clean = adjusted.answers.map(({ options, blankCount, ...rest }) => rest);
  return {
    answers: clean,
    needsMaterial: false,
    note: '演示数据，答案由内置示例题库生成',
    changedCount: adjusted.changedCount,
    votes: 1,
    conflicts: [],
  };
}

export async function testAIConnection({ baseUrl, apiKey, model, timeoutMs = 45000 }) {
  const started = Date.now();
  const reply = await callChat({
    baseUrl: normalizeBaseUrl(baseUrl),
    apiKey,
    model,
    messages: [{ role: 'user', content: '这是一次连通性测试，请只回复两个字母：OK' }],
    temperature: 0,
    maxTokens: 16,
    timeoutMs,
    category: 'test',
  });
  return {
    latencyMs: Date.now() - started,
    reply: String(reply).trim().slice(0, 80),
    model,
  };
}

export { OBJECTIVE_TYPES, sleep };
