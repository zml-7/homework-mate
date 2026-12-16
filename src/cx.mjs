import crypto from 'node:crypto';
import * as cheerio from 'cheerio';
import { AppError, cleanText, normalizeBaseUrl } from './util.mjs';
import { decodeFontMap, applyFontMap } from './font.mjs';

export const CX_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0';
export const CX_HOME = 'https://i.chaoxing.com/';
export const CX_BASE = 'https://i.chaoxing.com/base';
export const CX_LOGIN = 'https://passport2.chaoxing.com/login?refer=https%3A%2F%2Fi.chaoxing.com';

const TRANSFER_KEY = 'u2oh6Vu^HWe4_AES';
const COURSE_HOSTS = ['https://mooc1-1.chaoxing.com', 'https://mooc1.chaoxing.com'];
export const CHAPTER_QUIZ_TARGET_SCORE = 80;

function aesTransfer(text) {
  const key = Buffer.from(TRANSFER_KEY, 'utf8');
  const cipher = crypto.createCipheriv('aes-128-cbc', key, key);
  return Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()]).toString('base64');
}

function attrCI(el, name) {
  const attribs = el?.attribs || {};
  const key = Object.keys(attribs).find((k) => k.toLowerCase() === String(name).toLowerCase());
  return key ? attribs[key] : '';
}

function decodeEntities(value) {
  return String(value || '')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ');
}

function htmlToPlainText(html) {
  const $ = cheerio.load(`<div id="__cx_root">${String(html || '')}</div>`);
  $('#__cx_root br').replaceWith('\n');
  $('#__cx_root p, #__cx_root div, #__cx_root li, #__cx_root h1, #__cx_root h2, #__cx_root h3, #__cx_root h4, #__cx_root h5, #__cx_root h6, #__cx_root tr').each((_, el) => {
    $(el).append('\n');
  });
  $('#__cx_root script, #__cx_root style').remove();
  return cleanText($('#__cx_root').text()).replace(/[ \t]*\n[ \t]*/g, '\n');
}

function visiblePageText(html) {
  const $ = cheerio.load(`<body>${String(html || '')}</body>`);
  $('script, style, noscript').remove();
  return cleanText($('body').text()).replace(/\n{2,}/g, '\n');
}

function inputValueById($, ids) {
  for (const id of ids) {
    const el = $(`#${id}`);
    if (el.length) {
      const v = attrCI(el.get(0), 'value');
      if (v !== '') return v;
    }
    const named = $(`input[name="${id}"], input[type="hidden"][id="${id}"]`).first();
    if (named.length) {
      const v = attrCI(named.get(0), 'value');
      if (v !== '') return v;
    }
  }
  return '';
}

export class CookieJar {
  constructor(cookies = []) {
    this.cookies = new Map();
    for (const c of cookies || []) {
      if (c?.name) this.set(c.name, c.value, c);
    }
  }

  set(name, value, meta = {}) {
    this.cookies.set(name, {
      name,
      value: String(value ?? ''),
      domain: meta.domain || '',
      path: meta.path || '/',
      expires: meta.expires || null,
      secure: Boolean(meta.secure),
      httpOnly: Boolean(meta.httpOnly),
    });
  }

  get(name) {
    return this.cookies.get(name)?.value || '';
  }

  hasLogin() {
    return Boolean(this.get('_uid') && this.get('_d'));
  }

  uid() {
    return this.get('_uid') || '';
  }

  absorb(response) {
    let list = [];
    try {
      if (typeof response.headers.getSetCookie === 'function') list = response.headers.getSetCookie();
    } catch {}
    if (!list.length) {
      const raw = response.headers.get('set-cookie');
      if (raw) list = [raw];
    }
    for (const raw of list) {
      const first = String(raw).split(';')[0];
      const idx = first.indexOf('=');
      if (idx <= 0) continue;
      const name = first.slice(0, idx).trim();
      const value = first.slice(idx + 1).trim();
      const lower = String(raw).toLowerCase();
      const expMatch = lower.match(/expires=([^;]+)/);
      let expires = null;
      if (expMatch) {
        const t = Date.parse(expMatch[1]);
        if (Number.isFinite(t)) expires = new Date(t).toISOString();
      }
      this.set(name, value, {
        path: (lower.match(/path=([^;]+)/) || [])[1] || '/',
        expires,
        secure: /;\s*secure\b/.test(lower),
        httpOnly: /;\s*httponly\b/.test(lower),
      });
    }
  }

  header() {
    return [...this.cookies.values()].map((c) => `${c.name}=${c.value}`).join('; ');
  }

  toJSON() {
    return [...this.cookies.values()];
  }
}

export class ChaoxingClient {
  constructor({ cookies = [], onChange = null } = {}) {
    this.jar = new CookieJar(cookies);
    this.onChange = onChange;
  }

  notify() {
    try { this.onChange?.(this.jar.toJSON()); } catch {}
  }

  hasLogin() {
    return this.jar.hasLogin();
  }

  uid() {
    return this.jar.uid();
  }

  cookies() {
    return this.jar.toJSON();
  }

  async request(url, options = {}) {
    const maxHops = options.maxHops ?? 10;
    const timeoutMs = options.timeoutMs ?? 25_000;
    let current = /^https?:/i.test(String(url)) ? String(url) : new URL(String(url), CX_HOME).toString();
    let method = (options.method || 'GET').toUpperCase();
    let body = options.body;
    let referer = options.referer || CX_HOME;
    let result = null;

    for (let hop = 0; hop < maxHops; hop++) {
      const headers = {
        'User-Agent': CX_UA,
        Accept: options.accept || 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.7',
        Referer: referer,
        ...(options.headers || {}),
      };
      const cookieHeader = this.jar.header();
      if (cookieHeader) headers.Cookie = cookieHeader;

      let res;
      try {
        res = await fetch(current, {
          method,
          headers,
          body: method === 'GET' || method === 'HEAD' ? undefined : body,
          redirect: 'manual',
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (err) {
        const timedOut = err?.name === 'TimeoutError' || err?.name === 'AbortError';
        throw new AppError(timedOut ? '访问学习通超时' : `无法连接学习通：${err?.message || err}`, {
          code: 'CX_NETWORK',
          status: 502,
          hint: '请检查手机网络，确认可以正常打开学习通后再试。',
        });
      }
      this.jar.absorb(res);
      this.notify();
      const location = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && location) {
        const nextUrl = new URL(location, current).toString();
        referer = current;
        current = nextUrl;
        if (res.status === 303 || ((res.status === 301 || res.status === 302) && method === 'POST')) {
          method = 'GET';
          body = undefined;
        }
        continue;
      }
      const text = await res.text().catch(() => '');
      result = { status: res.status, url: current, text, headers: res.headers };
      break;
    }
    if (!result) throw new AppError('学习通跳转次数过多，已中止', { code: 'CX_REDIRECT_LOOP', status: 502 });
    return result;
  }

  looksLikeLoginPage(response) {
    const url = String(response?.url || '');
    const body = String(response?.text || '').slice(0, 6000);
    if (/passport2\.chaoxing\.com\/(login|fanya)/i.test(url)) return true;
    if (/id=["']loginBtn["']|name=["']uname["']|name=["']pwd["']/i.test(body) && /登录|学习通/.test(body)) return true;
    return false;
  }

  async login(username, password) {
    if (!username || !password) {
      throw new AppError('请填写学习通账号和密码', { code: 'MISSING_CREDENTIALS', status: 400 });
    }
    const page = await this.request(CX_LOGIN, { referer: CX_HOME });
    if (!page.text || page.status !== 200) {
      throw new AppError(`学习通登录页返回异常（HTTP ${page.status}）`, { code: 'CX_LOGIN_PAGE', status: 502 });
    }
    const $ = cheerio.load(page.text);
    const pick = (id, fallback = '') => {
      const el = $(`#${id}`);
      if (el.length) return attrCI(el.get(0), 'value') || fallback;
      return fallback;
    };
    const fid = pick('fid', '-1') || '-1';
    const refer = pick('refer', 'https%3A%2F%2Fi.chaoxing.com') || 'https%3A%2F%2Fi.chaoxing.com';
    const t = pick('t', 'true') || 'true';
    const forbidotherlogin = pick('forbidotherlogin', '0') || '0';
    const doubleFactorLogin = pick('doubleFactorLogin', '0') || '0';
    const independentId = pick('independentId', '0') || '0';
    const independentNameId = pick('independentNameId', '0') || '0';

    const form = new URLSearchParams({
      fid,
      uname: t === 'true' ? aesTransfer(username) : username,
      password: t === 'true' ? aesTransfer(password) : password,
      refer,
      t,
      forbidotherlogin,
      validate: '',
      doubleFactorLogin,
      independentId,
      independentNameId,
    });

    const api = 'https://passport2.chaoxing.com/fanyalogin';
    const res = await this.request(api, {
      method: 'POST',
      referer: CX_LOGIN,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest',
        Origin: 'https://passport2.chaoxing.com',
        Accept: 'application/json, text/javascript, */*; q=0.01',
      },
      body: form.toString(),
      maxHops: 1,
    });

    let data;
    try { data = JSON.parse(res.text); } catch {
      throw new AppError('学习通登录接口返回了无法识别的内容，站点可能已改版', {
        code: 'CX_LOGIN_CHANGED',
        status: 502,
        hint: `HTTP ${res.status}，返回片段：${String(res.text || '').slice(0, 120)}`,
      });
    }
    if (!data.status) {
      if (data.weakpwd) {
        throw new AppError('学习通要求先修改弱密码', {
          code: 'CX_WEAK_PASSWORD',
          hint: '请用学习通 App 或网页版登录并修改密码后重试。',
        });
      }
      const msg = String(data.msg2 || data.msg || '登录失败');
      if (/密码|账号|用户不存在|用户名|学号/.test(msg)) {
        throw new AppError(`学习通登录失败：${msg}`, { code: 'CX_BAD_CREDENTIALS', hint: '请核对账号与密码后重试。' });
      }
      if (/验证|滑块|安全|频繁/.test(msg)) {
        throw new AppError(`学习通要求完成安全验证：${msg}`, {
          code: 'CX_NEED_HUMAN',
          hint: '请先在手机浏览器打开 i.chaoxing.com 完成滑块/短信验证，再回来重试登录。',
        });
      }
      if (/冻结|锁定|限制/.test(msg)) {
        throw new AppError(`学习通账号受限：${msg}`, { code: 'CX_LOCKED', hint: '请先在学习通 App 中处理账号状态。' });
      }
      throw new AppError(`学习通登录失败：${msg}`, { code: 'CX_LOGIN_FAILED', hint: '请稍后重试，或先确认能在浏览器中正常登录学习通。' });
    }
    if (data.containTwoFactorLogin) {
      throw new AppError('学习通要求二次验证（短信或设备验证）', {
        code: 'CX_NEED_HUMAN',
        hint: '请先在手机浏览器中完成验证，再回来重试登录；也可以先用演示模式体验。',
      });
    }

    let target = '';
    try { target = decodeURIComponent(data.url || ''); } catch { target = data.url || ''; }
    if (!target) target = CX_BASE;
    await this.request(target, { referer: CX_LOGIN });
    if (!this.hasLogin()) await this.request(CX_BASE, { referer: target });
    if (!this.hasLogin()) await this.request(CX_HOME, { referer: CX_BASE });
    if (!this.hasLogin()) {
      throw new AppError('学习通登录接口返回成功，但没有拿到登录凭据', {
        code: 'CX_NO_COOKIE',
        hint: '可能是登录流程需要额外验证，请稍后重试，或先在浏览器中登录学习通。',
      });
    }
    return { ok: true, uid: this.uid(), targetUrl: target };
  }

  async listCourses() {
    const base = await this.request(CX_BASE, { referer: CX_HOME });
    if (this.looksLikeLoginPage(base)) {
      throw new AppError('学习通登录态已失效，请重新登录', { code: 'CX_SESSION_EXPIRED', status: 401, hint: '请到「我的 → 学习通」重新登录。' });
    }
    const body = new URLSearchParams({
      courseType: '1',
      courseFolderId: '0',
      baseEducation: '0',
      superstarClass: '',
      courseFolderSize: '0',
    }).toString();
    let lastError = null;
    for (const host of COURSE_HOSTS) {
      let res;
      try {
        res = await this.request(`${host}/mooc-ans/visit/courselistdata`, {
          method: 'POST',
          referer: CX_HOME,
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body,
        });
      } catch (err) {
        lastError = err;
        continue;
      }
      if (this.looksLikeLoginPage(res)) {
        throw new AppError('学习通登录态已失效，请重新登录', { code: 'CX_SESSION_EXPIRED', status: 401 });
      }
      if (!/stucoursemiddle/i.test(res.text || '')) {
        lastError = new AppError('课程列表接口没有返回课程数据', { code: 'CX_COURSE_LIST', status: 502 });
        continue;
      }
      const courses = parseCourseCards(res.text, host);
      if (courses.length) return courses;
      lastError = new AppError('课程列表里没有解析出课程', { code: 'CX_COURSE_LIST', status: 502 });
    }
    throw lastError || new AppError('获取课程列表失败', { code: 'CX_COURSE_LIST', status: 502 });
  }

  async getCoursePageParams(course) {
    if (!course?.entryUrl) throw new AppError('课程信息缺少入口地址', { code: 'CX_COURSE_PARAMS', status: 400 });
    const res = await this.request(course.entryUrl, { referer: CX_HOME });
    if (this.looksLikeLoginPage(res)) {
      throw new AppError('学习通登录态已失效，请重新登录', { code: 'CX_SESSION_EXPIRED', status: 401 });
    }
    const $ = cheerio.load(res.text || '');
    const params = {
      name: course.name || '',
      courseId: inputValueById($, ['courseid', 'courseId']) || course.courseId || '',
      classId: inputValueById($, ['clazzid', 'classId']) || course.classId || '',
      cpi: inputValueById($, ['cpi', 'personId']) || course.cpi || '',
      enc: inputValueById($, ['enc']) || course.enc || '',
      workEnc: inputValueById($, ['workEnc', 'workenc']),
      ut: inputValueById($, ['heardUt', 'ut']) || 's',
      t: inputValueById($, ['t']),
      moocDomain: normalizeBaseUrl(inputValueById($, ['moocDomainName', 'moocDomain'])) || 'https://mooc1.chaoxing.com',
      entryUrl: res.url || course.entryUrl,
    };
    const dd = $('dd[title]').first();
    if (dd.length && dd.attr('title')) params.name = dd.attr('title');
    if (!params.workEnc) {
      throw new AppError('课程页没有作业入口参数（workEnc），可能课程页已改版', {
        code: 'CX_COURSE_PARAMS',
        status: 502,
        hint: `课程「${course.name || ''}」的页面结构与预期不一致。`,
      });
    }
    return params;
  }

  async listWorks(course) {
    const params = await this.getCoursePageParams(course);
    const query = new URLSearchParams({
      courseId: params.courseId,
      classId: params.classId,
      cpi: params.cpi || '',
      ut: params.ut || 's',
      t: params.t || String(Date.now()),
      stuenc: params.enc || '',
      enc: params.workEnc,
    });
    const listUrl = `${params.moocDomain.replace(/\/+$/, '')}/mooc2/work/list?${query.toString()}`;
    const res = await this.request(listUrl, { referer: params.entryUrl || payloadReferer(course) });
    if (this.looksLikeLoginPage(res)) {
      throw new AppError('学习通登录态已失效，请重新登录', { code: 'CX_SESSION_EXPIRED', status: 401 });
    }
    const works = parseWorkListHtml(res.text, res.url || listUrl, course);
    return works.map((w) => ({ ...w, courseId: course.courseId, classId: course.classId, cpi: course.cpi, courseName: course.name || params.name }));
  }

  async indexWorks({ maxCourses = 10, log = () => {} } = {}) {
    const courses = await this.listCourses();
    log(`已取到 ${courses.length} 门课程`);
    const picked = courses.slice(0, Math.max(1, Number(maxCourses) || 10));
    const works = [];
    let lastError = null;
    let okCourses = 0;
    for (let i = 0; i < picked.length; i++) {
      const course = picked[i];
      try {
        const list = await this.listWorks(course);
        works.push(...list);
        okCourses++;
        log(`课程「${course.name}」：${list.length} 项作业`);
      } catch (err) {
        lastError = err;
        if (err?.code === 'CX_SESSION_EXPIRED') throw err;
        log(`课程「${course.name}」读取失败：${err?.message || err}`);
      }
    }
    if (!okCourses && lastError) throw lastError;
    return { courses: picked.length, works: works.map((w, i) => ({ ...w, courseAccent: ['blue', 'violet', 'amber', 'green'][i % 4] })) };
  }

  async openWork(work) {
    if (!work?.url) throw new AppError('作业缺少作答地址', { code: 'CX_WORK_URL', status: 400 });
    const res = await this.request(work.url, { referer: CX_HOME });
    if (this.looksLikeLoginPage(res)) {
      throw new AppError('学习通登录态已失效，请重新登录', { code: 'CX_SESSION_EXPIRED', status: 401 });
    }
    const finalUrl = res.url || work.url;
    const questions = parseQuestionsFromHtml(res.text);
    if (!questions.length) {
      const text = visiblePageText(res.text).slice(0, 260);
      throw new AppError(`没有进入作业作答页，可能作业已完成、已截止或页面已改版${text ? `。页面提示：${text.slice(0, 120)}` : ''}`, {
        code: 'CX_NO_QUESTIONS',
        status: 400,
        hint: '请先在学习通里确认该作业仍可作答，再刷新列表重试。',
      });
    }
    const kind = computeKind(questions, res.text);
    return {
      ...work,
      taskUrl: finalUrl,
      entryUrl: work.url,
      questions,
      questionCount: questions.length,
      kind,
      typeLabel: kindLabel(kind),
      viewMode: !/\/dowork/i.test(finalUrl),
      source: 'real',
    };
  }

  extractTaskVars(html, fallback = {}) {
    const src = String(html || '');
    const grab = (name, fb = '') => {
      const re1 = new RegExp(`(?:var|let|const)?\\s*${name}\\s*=\\s*["']([^"']*)["']`);
      const m1 = src.match(re1);
      if (m1) return m1[1];
      const re2 = new RegExp(`(?:var|let|const)?\\s*${name}\\s*=\\s*([^;\\s]+)`);
      const m2 = src.match(re2);
      return m2 ? m2[1].replace(/^["']|["']$/g, '') : fb;
    };
    const host = grab('_HOST_CP2_', '') || 'https://mooc1.chaoxing.com';
    const clientFn = src.match(/function\s+clientType\s*\([^)]*\)\s*\{[\s\S]{0,240}?return\s*["']([^"']+)["']/);
    const formFn = src.match(/function\s+getformType\s*\([^)]*\)\s*\{[\s\S]{0,240}?return\s*["']([^"']+)["']/);
    return {
      hostCp2: host.replace(/\/+$/, ''),
      courseId: grab('courseId', fallback.courseId || ''),
      classId: grab('classId', fallback.classId || ''),
      cpi: grab('cpi', fallback.cpi || ''),
      ua: clientFn ? clientFn[1] : '1',
      formType: formFn ? formFn[1] : '1',
    };
  }

  async postWork(work, answersArr, { submit }) {
    const taskUrl = work.taskUrl || work.url;
    if (!taskUrl) throw new AppError('作业缺少作答页地址，请重新打开作业', { code: 'CX_WORK_URL', status: 400 });
    const res = await this.request(taskUrl, { referer: work.entryUrl || CX_HOME });
    if (this.looksLikeLoginPage(res)) {
      throw new AppError('学习通登录态已失效，请重新登录', { code: 'CX_SESSION_EXPIRED', status: 401 });
    }
    const html = res.text || '';
    const finalUrl = res.url || taskUrl;
    const $ = cheerio.load(html);
    const form = $('#submitForm').first();
    if (!form.length) {
      throw new AppError('作答页里没有找到提交表单，页面结构可能已改版', {
        code: 'CX_FORM_MISSING',
        hint: '请到手机浏览器打开该作业页确认是否仍可作答。',
      });
    }
    const action = attrCI(form.get(0), 'action');
    if (!action) {
      throw new AppError('提交表单缺少目标地址，页面结构可能已改版', { code: 'CX_FORM_MISSING' });
    }
    const qids = $('.questionLi').map((_, el) => attrCI(el, 'data') || String(attrCI(el, 'id') || '').replace(/^question/, '')).get().filter(Boolean);
    if (!qids.length) throw new AppError('作答页里没有题目，可能作业已截止', { code: 'CX_NO_QUESTIONS' });

    const fields = new Map();
    form.find('input').each((_, el) => {
      const name = attrCI(el, 'name');
      if (!name) return;
      const type = attrCI(el, 'type').toLowerCase();
      if (['submit', 'button', 'reset', 'image', 'file'].includes(type)) return;
      if ((type === 'checkbox' || type === 'radio') && !/\bchecked\b/i.test(String(el.attribs?.checked ?? '')) && !Object.prototype.hasOwnProperty.call(el.attribs || {}, 'checked')) return;
      fields.set(name, attrCI(el, 'value'));
    });
    form.find('textarea').each((_, el) => {
      const name = attrCI(el, 'name');
      if (name) fields.set(name, $(el).text() || '');
    });
    form.find('select').each((_, el) => {
      const name = attrCI(el, 'name');
      if (!name) return;
      const opt = $(el).find('option[selected]').first();
      fields.set(name, opt.length ? attrCI(opt.get(0), 'value') : '');
    });

    const idIndex = new Map();
    form.find('[id]').each((_, el) => idIndex.set(attrCI(el, 'id'), el));
    const nameIndex = new Map();
    form.find('[name]').each((_, el) => nameIndex.set(attrCI(el, 'name'), el));

    const attach = (el, value) => {
      const name = attrCI(el, 'name') || attrCI(el, 'id');
      if (name) fields.set(name, value);
    };

    let missing = 0;
    for (const ans of answersArr || []) {
      if (ans.missing) continue;
      const qid = String(ans.id);
      if (ans.type === 'blank' && Array.isArray(ans.answer)) {
        ans.answer.forEach((value, i) => {
          const key = `${qid}${i + 1}`;
          const el = idIndex.get(`answerEditor${key}`) || nameIndex.get(`answerEditor${key}`) || idIndex.get(`answer${key}`) || nameIndex.get(`answer${key}`);
          if (el) attach(el, String(value ?? ''));
          else missing++;
        });
      } else {
        const value = Array.isArray(ans.answer) ? ans.answer.join('\n') : String(ans.answer ?? '');
        const candidates = [`answer${qid}`, `answerEditor${qid}`, `answer${qid}1`, `answerEditor${qid}1`];
        let el = null;
        for (const key of candidates) {
          el = idIndex.get(key) || nameIndex.get(key);
          if (el) break;
        }
        if (el) attach(el, value);
        else missing++;
      }
    }
    if (missing > 0) {
      throw new AppError(`有 ${missing} 个作答字段在页面上找不到，无法自动填写`, {
        code: 'CX_FIELDS_MISSING',
        hint: '可以把题目详情里的答案复制到学习通中手动填写。',
      });
    }

    fields.set('pyFlag', submit ? '' : '1');
    fields.set('questionIds', `${qids.join(',')},`);

    const vars = this.extractTaskVars(html, work);
    if (submit) {
      try {
        const vq = new URLSearchParams({ courseId: vars.courseId, classId: vars.classId, cpi: vars.cpi });
        await this.request(`${vars.hostCp2}/work/validate?${vq.toString()}`, {
          referer: finalUrl,
          headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json, text/javascript, */*; q=0.01' },
          timeoutMs: 25_000,
        });
      } catch {
        // 与页面一致：校验失败不阻断提交，由提交接口给出最终结果。
      }
    }

    let postUrl;
    try {
      postUrl = new URL(decodeEntities(action), finalUrl);
    } catch {
      throw new AppError('提交表单的目标地址无效', { code: 'CX_FORM_ACTION' });
    }
    postUrl.searchParams.set('ua', vars.ua || '1');
    postUrl.searchParams.set('formType', vars.formType || '1');
    postUrl.searchParams.set('saveStatus', '1');
    postUrl.searchParams.set('version', '1');
    if (!submit) postUrl.searchParams.set('pyFlag', '1');

    const post = await this.request(postUrl.toString(), {
      method: 'POST',
      referer: finalUrl,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest',
        Accept: 'application/json, text/javascript, */*; q=0.01',
      },
      body: [...fields.entries()].map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v ?? '')}`).join('&'),
      timeoutMs: 45_000,
    });
    let data = null;
    try { data = JSON.parse(post.text || '{}'); } catch {
      throw new AppError('学习通提交接口返回了无法识别的内容', {
        code: 'CX_SUBMIT_BAD_RESPONSE',
        hint: `HTTP ${post.status}，返回片段：${String(post.text || '').slice(0, 140)}`,
      });
    }
    const ok = post.status < 400 && (
      Number(data?.status) === 1 ||
      data?.status === true ||
      data?.status === 'true' ||
      data?.success === true ||
      Number(data?.code) === 1
    );
    if (!ok) {
      const msg = data?.msg || data?.message || data?.error || JSON.stringify(data).slice(0, 180);
      if (post.status === 401 || /登录|login/i.test(String(msg))) {
        throw new AppError('学习通登录态已失效，请重新登录', { code: 'CX_SESSION_EXPIRED', status: 401 });
      }
      throw new AppError(`${submit ? '提交' : '保存'}失败：${String(msg).slice(0, 200)}`, {
        code: submit ? 'CX_SUBMIT_FAILED' : 'CX_SAVE_FAILED',
        hint: '答案已经保留在题目详情里，可以复制后到学习通手动填写。',
      });
    }
    return { ok: true, mode: submit ? 'submit' : 'save', data };
  }

  /* ------------------------------------------------------------------
     chapter quizzes (章节测验): chapter task points, doHomeWorkNew pages
     ------------------------------------------------------------------ */

  async getChapterList(course) {
    if (!course?.entryUrl) throw new AppError('课程信息缺少入口地址', { code: 'CX_COURSE_PARAMS', status: 400 });
    const entry = await this.request(course.entryUrl, { referer: CX_HOME });
    if (this.looksLikeLoginPage(entry)) {
      throw new AppError('学习通登录态已失效，请重新登录', { code: 'CX_SESSION_EXPIRED', status: 401 });
    }
    const $ = cheerio.load(entry.text || '');
    const hv = (id) => attrCI($('#' + id).get(0), 'value');
    const courseId = hv('courseid') || course.courseId || '';
    const classId = hv('clazzid') || course.classId || '';
    const cpi = hv('cpi') || course.cpi || '';
    const enc = hv('enc') || '';
    const q = new URLSearchParams({
      courseid: courseId,
      clazzid: classId,
      cpi,
      ut: 's',
      t: hv('t'),
      userId: hv('userId'),
      enc2: hv('enc2'),
      stuenc: enc,
      pageHeader: '1',
    });
    const list = await this.request(`https://mooc2-ans.chaoxing.com/mooc2-ans/mycourse/studentcourse?${q.toString()}`, {
      referer: course.entryUrl,
      timeoutMs: 25_000,
    });
    if (this.looksLikeLoginPage(list)) {
      throw new AppError('学习通登录态已失效，请重新登录', { code: 'CX_SESSION_EXPIRED', status: 401 });
    }
    const studyEncMatch = String(list.text || '').match(/var\s+enc\s*=\s*["']([^"']+)/);
    const studyEnc = studyEncMatch ? studyEncMatch[1] : '';
    return { params: { courseId, classId, cpi, enc, studyEnc }, chapters: parseChapterListHtml(list.text || '') };
  }

  chapterStudyUrl(params, chapter) {
    const q = new URLSearchParams({
      chapterId: String(chapter.chapterId || ''),
      courseId: String(chapter.courseId || params.courseId || ''),
      clazzid: String(chapter.classId || params.classId || ''),
      cpi: String(params.cpi || ''),
      enc: String(params.studyEnc || params.enc || ''),
      mooc2: '1',
    });
    return `https://mooc1.chaoxing.com/mycourse/studentstudy?${q.toString()}`;
  }

  async fetchChapterCards(chapter, params, num) {
    const u = new URL('https://mooc1.chaoxing.com/mooc-ans/knowledge/cards');
    for (const [k, v] of Object.entries({
      clazzid: chapter.classId || params.classId,
      courseid: chapter.courseId || params.courseId,
      knowledgeid: chapter.chapterId,
      num: String(num),
      ut: 's',
      cpi: params.cpi,
      v: '2025-0424-1038-4',
      mooc2: '1',
      isMicroCourse: 'false',
      editorPreview: '0',
      crossId: '0',
    })) u.searchParams.set(k, v);
    return this.request(u.toString(), {
      referer: 'https://mooc1.chaoxing.com/mycourse/studentstudy',
      timeoutMs: 18_000,
    });
  }

  /**
   * Scan the card pages of unfinished chapters and collect "workid" chapter-quiz task points.
   * This is intentionally a separate, slower pass from the regular homework list.
   */
  async scanChapterQuizzes(course, { concurrency = 3, onChapter = null, onStart = null, onlyUnfinished = false, limit = 0 } = {}) {
    const { params, chapters } = await this.getChapterList(course);
    let targets = (chapters || []).filter((c) => !onlyUnfinished || Number(c.unfin) > 0);
    if (Number(limit) > 0) targets = targets.slice(0, Number(limit));
    try { onStart?.({ course, targets: targets.length, chapters: (chapters || []).length }); } catch {}
    const works = [];
    const videos = [];
    let cursor = 0;
    const scanOne = async (chapter) => {
      const quizWorks = [];
      const quizSeen = new Set();
      const allAtts = [];
      const attSeen = new Set();
      for (let num = 0; num < 4; num++) {
        let res;
        try {
          res = await this.fetchChapterCards(chapter, params, num);
        } catch (err) {
          if (err?.code === 'CX_SESSION_EXPIRED') throw err;
          break;
        }
        const html = res.text || '';
        if (!html || html.length < 500) break;
        const data = extractBalancedAfter(html, 'mArg=');
        if (!data || !Array.isArray(data.attachments) || !data.attachments.length) break;
        const defaults = data.defaults || {};
        for (const att of data.attachments) {
          const type = String(att.type || '').toLowerCase();
          const prop = att.property && typeof att.property === 'object' ? att.property : {};
          const isWork = type === 'workid' || prop.module === 'work' || String(prop.worktype || '').toLowerCase().startsWith('work');
          const attKey = [type, att.jobid || '', att.objectId || '', prop.workid || prop.objectid || '', att.otherInfo || ''].join('|');
          if (!attSeen.has(attKey)) { attSeen.add(attKey); allAtts.push(att); }
          if (!isWork) continue;
          const workid = String(prop.workid || prop._workid || '').trim();
          if (!workid) continue;
          const unique = `${chapter.chapterId}-${workid}`;
          if (quizSeen.has(unique)) continue;
          quizSeen.add(unique);
          const jobid = String(att.jobid || prop._jobid || prop.jobid || `work-${workid}`).trim();
          const title = cleanText(String(prop.title || chapter.title || '章节测验'));
          quizWorks.push({
            id: `cq-${chapter.courseId}-${chapter.chapterId}-${workid}`,
            workId: workid,
            name: title,
            kind: 'quiz',
            typeLabel: '章节测验',
            status: '章节测验',
            leftText: '',
            completed: false,
            expired: false,
            source: 'chapter-quiz',
            courseId: chapter.courseId,
            classId: chapter.classId,
            courseName: course.name || '',
            chapterId: chapter.chapterId,
            chapterTitle: chapter.title || title,
            quiz: {
              workid,
              jobid,
              worktype: String(prop.worktype || 'workA'),
              mid: String(prop.mid || ''),
              enc: String(att.enc || ''),
              ktoken: String(defaults.ktoken || ''),
              cpi: String(defaults.cpi || params.cpi || ''),
              cardNum: num,
              chapterId: chapter.chapterId,
              courseId: chapter.courseId,
              classId: chapter.classId,
            },
          });
        }
      }

      const videoTasks = allAtts
        .filter((att) => String(att.type || '').toLowerCase() === 'video')
        .map((att) => {
          const prop = att.property && typeof att.property === 'object' ? att.property : {};
          const objectId = String(att.objectId || prop.objectid || '');
          const jobid = String(att.jobid || prop._jobid || '');
          const durationSec = Number(att.attDuration) || 0;
          const rawProgress = (Number(att.playTime) || 0) / 1000;
          const progressSec = durationSec > 0 ? Math.min(durationSec, rawProgress) : rawProgress;
          return {
            id: `cv-${chapter.courseId}-${chapter.chapterId}-${objectId || jobid || prop.title || 'video'}`,
            name: cleanText(String(prop.title || prop.name || chapter.title || '视频')),
            type: 'video',
            courseId: String(chapter.courseId || ''),
            courseName: course.name || '',
            chapterId: String(chapter.chapterId || ''),
            chapterTitle: chapter.title || '',
            objectId,
            jobid,
            isPassed: att.isPassed === true,
            passedKnown: typeof att.isPassed === 'boolean',
            durationSec,
            progressSec,
            studyUrl: this.chapterStudyUrl(params, chapter),
          };
        });
      // 章节列表给出本小节剩余任务数。只有非测验任务都有明确的 isPassed 时才用差值推断；
      // 遇到缺失状态（PPT/文档、未开始的视频等）就直接读取测验页真实状态，
      // 这样“分数低于及格线、待重做”的测验不会被误标成已完成。
      if (quizWorks.length) {
        const unfin = Number(chapter.unfin) || 0;
        const nonQuiz = allAtts.filter((att) => {
          const type = String(att.type || '').toLowerCase();
          const prop = att.property && typeof att.property === 'object' ? att.property : {};
          const isWork = type === 'workid' || prop.module === 'work' || String(prop.worktype || '').toLowerCase().startsWith('work');
          return !isWork;
        });
        const knownPending = nonQuiz.filter((att) => att.isPassed === false).length;
        const unknownNonQuiz = nonQuiz.filter((att) => typeof att.isPassed !== 'boolean').length;
        let inferred = null;
        if (unfin === 0) inferred = 'completed';
        else if (unknownNonQuiz === 0 && quizWorks.length === 1) {
          const pendingQuiz = Math.min(quizWorks.length, Math.max(0, unfin - knownPending));
          inferred = pendingQuiz <= 0 ? 'completed' : 'pending';
        }
        if (inferred === 'pending') {
          for (const w of quizWorks) { w.completed = false; w.status = '章节测验'; }
        } else {
          for (const w of quizWorks) {
            let st = null;
            try { st = await this.probeChapterQuizStatus(w); }
            catch (err) { if (err?.code === 'CX_SESSION_EXPIRED') throw err; }
            if (st && st.known) {
              if (st.completed) {
                w.platformCompleted = true;
                const hasScore = st.score !== null && st.score !== undefined && st.score !== '';
                const score = hasScore ? Number(st.score) : NaN;
                if (Number.isFinite(score)) w.score = score;
                if (Number.isFinite(Number(st.retestRemaining))) w.retestRemaining = Number(st.retestRemaining);
                const fullKnown = Number(st.fullScore) > 0 ? Number(st.fullScore) : (Number(w.fullScore) > 0 ? Number(w.fullScore) : NaN);
                if (Number.isFinite(fullKnown)) w.fullScore = fullKnown;
                const targetScore = Number.isFinite(fullKnown) && fullKnown > 0 ? fullKnown : CHAPTER_QUIZ_TARGET_SCORE;
                w.targetScore = targetScore;
                if (Number.isFinite(score) && score + 0.05 < targetScore) w.belowTarget = true;
                // 学习通已经判定“已完成/已批阅”的测验，不再进入重做队列；低分只做标记显示。
                w.completed = true;
                w.status = '已完成';
              } else {
                w.completed = false;
                w.status = st.status || '章节测验';
              }
            } else if (inferred === 'completed') {
              w.completed = true;
              w.status = '已完成';
            } else {
              w.completed = false;
              w.status = '章节测验';
              w.statusUnknown = true;
            }
          }
        }
      }
      return { works: quizWorks, videos: videoTasks };
    };
    const worker = async () => {
      while (cursor < targets.length) {
        const chapter = targets[cursor++];
        let found = { works: [], videos: [] };
        try {
          found = await scanOne(chapter);
        } catch (err) {
          if (err?.code === 'CX_SESSION_EXPIRED') throw err;
        }
        if (found?.works?.length) works.push(...found.works);
        if (found?.videos?.length) videos.push(...found.videos);
        try { onChapter?.(chapter, found?.works || [], found?.videos || []); } catch {}
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(6, concurrency)) }, worker));
    return { works, videos, scanned: targets.length, chapters: chapters.length };
  }

  async probeChapterQuizStatus(work) {
    if (!work || !work.quiz) return { known: false };
    let url;
    try { url = this.chapterQuizApiUrl(work); } catch { return { known: false }; }
    let res;
    try {
      res = await this.request(url, {
        referer: 'https://mooc1.chaoxing.com/mycourse/studentstudy',
        timeoutMs: 25_000,
      });
    } catch (err) {
      if (err?.code === 'CX_SESSION_EXPIRED') throw err;
      return { known: false };
    }
    if (this.looksLikeLoginPage(res)) {
      throw new AppError('学习通登录态已失效，请重新登录', { code: 'CX_SESSION_EXPIRED', status: 401 });
    }
    const html = res.text || '';
    if (res.status === 403 || /很抱歉[，,]?您没有权限访问这个页面|没有权限访问这个页面/.test(html)) {
      return { known: false, forbidden: true };
    }
    if (/教师未创建完成|教师未创建该测验/.test(html)) {
      return { known: true, completed: false, status: '待完成' };
    }
    const text = visiblePageText(html);
    const hasForm = /id=["']form1["']/i.test(html) && /class=["'][^"']*singleQuesId/i.test(html);
    if (hasForm) {
      const redo = /未达到及格线|请重做|待重做|重新作答/.test(text);
      return { known: true, completed: false, status: redo ? '待重做' : '待完成' };
    }
    if (/已批阅|已完成|已提交|本次成绩|我的答案/.test(html) || /已批阅|已完成|已提交|本次成绩/.test(text)) {
      const $ = cheerio.load(html);
      const finalText = $('.Finalresult').first().text().replace(/\s+/g, ' ').trim();
      const currentText = $('.achievement').first().text().replace(/\s+/g, ' ').trim();
      const scoreMatch = finalText.match(/([0-9]+(?:\.[0-9]+)?)/)
        || currentText.match(/([0-9]+(?:\.[0-9]+)?)/)
        || text.match(/最终成绩\s*([0-9]+(?:\.[0-9]+)?)\s*分/)
        || text.match(/本次成绩\s*([0-9]+(?:\.[0-9]+)?)\s*分/)
        || text.match(/最高(?:得分|成绩)\s*[:：]?\s*([0-9]+(?:\.[0-9]+)?)/);
      const redoText = $('a[onclick*="redoTest"]').first().text().replace(/\s+/g, ' ').trim() || text;
      const remainingMatch = redoText.match(/剩余\s*(\d+)\s*次/);
      const fullMatch = text.match(/满分\s*[:：]?\s*([0-9]+(?:\.[0-9]+)?)/);
      return {
        known: true, completed: true, status: '已完成',
        score: scoreMatch ? Number(scoreMatch[1]) : null,
        fullScore: fullMatch ? Number(fullMatch[1]) : null,
        retestRemaining: remainingMatch ? Number(remainingMatch[1]) : null,
      };
    }
    return { known: false };
  }

  async refreshChapterQuizMeta(work) {
    const qz = (work && work.quiz) || {};
    const wanted = String(qz.workid || '').trim();
    if (!work || !work.courseId || !work.chapterId || !wanted) return false;
    const params = {
      courseId: work.courseId,
      classId: work.classId || qz.classId || '',
      cpi: qz.cpi || '',
    };
    const chapter = { courseId: work.courseId, classId: work.classId || qz.classId || '', chapterId: work.chapterId };
    for (let num = 0; num < 4; num++) {
      let res;
      try { res = await this.fetchChapterCards(chapter, params, num); }
      catch (err) { if (err?.code === 'CX_SESSION_EXPIRED') throw err; break; }
      const html = res.text || '';
      const data = extractBalancedAfter(html, 'mArg=');
      if (!data || !Array.isArray(data.attachments) || !data.attachments.length) break;
      const defaults = data.defaults || {};
      for (const att of data.attachments) {
        const type = String(att.type || '').toLowerCase();
        const prop = att.property && typeof att.property === 'object' ? att.property : {};
        const isWork = type === 'workid' || prop.module === 'work' || String(prop.worktype || '').toLowerCase().startsWith('work');
        if (!isWork) continue;
        const workid = String(prop.workid || prop._workid || '').trim();
        if (workid !== wanted) continue;
        work.quiz = {
          ...qz,
          workid,
          jobid: String(att.jobid || prop._jobid || prop.jobid || qz.jobid || `work-${workid}`),
          worktype: String(prop.worktype || qz.worktype || 'workA'),
          mid: String(prop.mid || qz.mid || ''),
          enc: String(att.enc || ''),
          ktoken: String(defaults.ktoken || ''),
          cpi: String(defaults.cpi || qz.cpi || ''),
          cardNum: num,
        };
        return true;
      }
    }
    return false;
  }

  chapterQuizApiUrl(work) {
    const qz = work.quiz || {};
    if (!qz.workid || !qz.jobid || !work.courseId) {
      throw new AppError('章节测验缺少打开参数，请重新扫描章节测验', { code: 'CHAPTER_QUIZ_META', status: 400 });
    }
    const u = new URL('https://mooc1.chaoxing.com/mooc-ans/api/work');
    const entries = {
      api: '1',
      workId: qz.workid,
      jobid: qz.jobid,
      originJobId: qz.jobid,
      needRedirect: 'true',
      skipHeader: 'true',
      knowledgeid: work.chapterId || qz.chapterId || '',
      ktoken: qz.ktoken || '',
      cpi: qz.cpi || '',
      ut: 's',
      clazzId: work.classId || qz.classId || '',
      type: '',
      enc: qz.enc || '',
      mooc2: '1',
      courseid: work.courseId || qz.courseId || '',
    };
    for (const [k, v] of Object.entries(entries)) u.searchParams.set(k, v);
    return u.toString();
  }

  async retestChapterQuiz(work) {
    if (!work || !work.quiz) return { ok: false, reason: 'no_quiz' };
    try { await this.refreshChapterQuizMeta(work); } catch (err) { if (err?.code === 'CX_SESSION_EXPIRED') throw err; }
    let review;
    try {
      review = await this.request(this.chapterQuizApiUrl(work), {
        referer: 'https://mooc1.chaoxing.com/mycourse/studentstudy',
        timeoutMs: 30_000,
      });
    } catch (err) {
      if (err?.code === 'CX_SESSION_EXPIRED') throw err;
      return { ok: false, reason: 'network' };
    }
    if (this.looksLikeLoginPage(review)) throw new AppError('学习通登录态已失效，请重新登录', { code: 'CX_SESSION_EXPIRED', status: 401 });
    const html = review.text || '';
    if (review.status === 403 || /很抱歉[，,]?您没有权限访问这个页面|没有权限访问这个页面/.test(html)) return { ok: false, reason: 'forbidden' };
    const $ = cheerio.load(html);
    const val = (id) => String($('#' + id).val() || $('input[name="' + id + '"]').val() || '').trim();
    const params = {
      courseId: val('courseId'), classId: val('classId'), workId: val('workId'),
      workAnswerId: val('workAnswerId'), knowledgeid: val('knowledgeid'), jobid: val('jobid'),
      originJobId: val('originJobId'), enc: val('enc'), cpi: val('cpi'),
      mooc2: '1', wMicroNodeId: '0',
    };
    if (!params.workId || !params.workAnswerId) return { ok: false, reason: 'not_completed' };
    const ret = await this.request('https://mooc1.chaoxing.com/mooc-ans/work/retest?' + new URLSearchParams(params).toString(), {
      referer: this.chapterQuizApiUrl(work),
      headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json, text/javascript, */*; q=0.01' },
      timeoutMs: 30_000,
    });
    let data = null;
    try { data = JSON.parse(ret.text || '{}'); } catch {}
    if (!data?.status) return { ok: false, reason: String(data?.msg || 'retest_failed').slice(0, 80) };
    await this.refreshChapterQuizMeta(work);
    return { ok: true, url: data.url || '' };
  }

  async fetchChapterQuizPage(work) {
    try { await this.refreshChapterQuizMeta(work); } catch (err) { if (err?.code === 'CX_SESSION_EXPIRED') throw err; }
    const url = this.chapterQuizApiUrl(work);
    const res = await this.request(url, {
      referer: 'https://mooc1.chaoxing.com/mycourse/studentstudy',
      timeoutMs: 30_000,
    });
    if (this.looksLikeLoginPage(res)) {
      throw new AppError('学习通登录态已失效，请重新登录', { code: 'CX_SESSION_EXPIRED', status: 401 });
    }
    const html = res.text || '';
    if (res.status === 403 || /很抱歉[，,]?您没有权限访问这个页面|没有权限访问这个页面/.test(html)) {
      throw new AppError('学习通返回 403，当前没有权限访问这份章节测验', {
        code: 'CHAPTER_QUIZ_FORBIDDEN', status: 403,
        hint: '通常是测验已完成、尚未解锁或登录参数过期。请先重新扫描章节测验，再打开；仍失败时在课程页确认它是否已解锁。',
      });
    }
    if (/教师未创建完成|教师未创建该测验/.test(html)) {
      throw new AppError('教师尚未完成这份章节测验的组卷', { code: 'CHAPTER_QUIZ_NOT_READY', status: 400 });
    }
    const hasForm = /id=["']form1["']/i.test(html) && /class=["'][^"']*singleQuesId/i.test(html);
    if (!hasForm) {
      const text = visiblePageText(html).slice(0, 240);
      if (/已批阅|已完成|已提交|本次成绩|我的答案/.test(html + text)) {
        throw new AppError('这份章节测验已完成或已批阅，不需要再次作答', { code: 'CHAPTER_QUIZ_DONE', status: 400 });
      }
      throw new AppError(`章节测验页面结构不符合预期${text ? `：${text.slice(0, 120)}` : ''}`, {
        code: 'CHAPTER_QUIZ_PAGE',
        status: 502,
        hint: '请重新扫描章节测验后再试；页面明显改版时需要在 src/cx.mjs 里调整解析。',
      });
    }
    const fontMap = decodeFontMap(html);
    const parsed = parseChapterQuizHtml(html, fontMap);
    if (!parsed.questions.length) {
      throw new AppError('章节测验页面里没有解析到题目', { code: 'CHAPTER_QUIZ_EMPTY', status: 400 });
    }
    return { res, html, parsed, fontMap, taskUrl: res.url || url };
  }

  async openChapterQuiz(work, { allowRetest = false } = {}) {
    let page;
    try {
      page = await this.fetchChapterQuizPage(work);
    } catch (err) {
      const score = Number(work?.score);
      if (allowRetest && work?.forceRetest === true && err?.code === 'CHAPTER_QUIZ_DONE' && Number.isFinite(score) && score < CHAPTER_QUIZ_TARGET_SCORE) {
        const retry = await this.retestChapterQuiz(work);
        if (!retry.ok) {
          throw new AppError(`最高分 ${score} 分，低于${CHAPTER_QUIZ_TARGET_SCORE}分，重做未能开始`, {
            code: 'CHAPTER_QUIZ_RETEST_FAILED', status: 400,
            hint: retry.reason === 'forbidden' ? '学习通不允许访问重做页，请先确认测验已解锁。' : `学习通返回：${retry.reason || '重做次数不足或接口失败'}`,
          });
        }
        page = await this.fetchChapterQuizPage(work);
      } else {
        throw err;
      }
    }
    const questions = page.parsed.questions;
    const kind = computeKind(questions, page.html);
    return {
      ...work,
      name: page.parsed.title || work.name,
      taskUrl: page.taskUrl,
      entryUrl: page.taskUrl,
      questions,
      questionCount: questions.length,
      kind: kind === 'unknown' ? 'quiz' : kind,
      typeLabel: '章节测验',
      source: 'chapter-quiz',
      viewMode: false,
    };
  }

  /**
   * Save/submit a chapter quiz through the doHomeWorkNew form endpoints.
   * Only single / multi / judge questions are filled; other types stop with a readable error.
   */
  async saveChapterQuiz(work, { answers }, { submit = false } = {}) {
    const page = await this.fetchChapterQuizPage(work);
    const questions = page.parsed.questions;
    const byId = new Map(questions.map((q) => [String(q.id), q]));
    const answerMap = new Map();
    for (const a of answers || []) {
      if (a?.missing) continue;
      const qid = String(a.id);
      const q = byId.get(qid);
      if (!q) continue;
      answerMap.set(qid, a.answer);
    }
    const missing = questions.filter((q) => {
      const value = answerMap.get(String(q.id));
      if (!answerMap.has(String(q.id)) || value == null) return true;
      if (Array.isArray(value)) return value.length === 0 || value.every((v) => String(v ?? '').trim() === '');
      return String(value).trim() === '';
    });
    if (missing.length) {
      throw new AppError(`还有 ${missing.length} 道题没有答案，未提交章节测验`, { code: 'CHAPTER_QUIZ_INCOMPLETE' });
    }

    const $ = cheerio.load(page.html);
    const form = $('#form1').first();
    if (!form.length) throw new AppError('章节测验页里没有找到作答表单', { code: 'CHAPTER_QUIZ_FORM' });

    const fields = new Map();
    form.find('input').each((_, el) => {
      const name = attrCI(el, 'name');
      if (!name) return;
      const type = attrCI(el, 'type').toLowerCase();
      if (['submit', 'button', 'reset', 'image', 'file'].includes(type)) return;
      if ((type === 'checkbox' || type === 'radio') && !Object.prototype.hasOwnProperty.call(el.attribs || {}, 'checked')) return;
      fields.set(name, attrCI(el, 'value'));
    });
    form.find('textarea').each((_, el) => {
      const name = attrCI(el, 'name');
      if (name) fields.set(name, $(el).text() || '');
    });

    for (const [qid, raw] of answerMap.entries()) {
      const q = byId.get(String(qid));
      if (q.type === 'blank') {
        const list = (Array.isArray(raw) ? raw : [raw]).map((v) => String(v ?? '').trim());
        const count = Math.max(1, Number(q.blankCount) || list.length || 1);
        for (let i = 0; i < count; i++) {
          const editorKey = `answerEditor${qid}${i + 1}`;
          const numberedKey = `answer${qid}${i + 1}`;
          const key = fields.has(editorKey) ? editorKey : fields.has(numberedKey) ? numberedKey : editorKey;
          fields.set(key, list[i] ?? '');
        }
        if (!fields.has(`tiankongsize${qid}`)) fields.set(`tiankongsize${qid}`, String(count));
        fields.set(`answer${qid}`, list.slice(0, count).join(''));
        continue;
      }
      if (q.type === 'short') {
        const value = Array.isArray(raw) ? raw.map((v) => String(v ?? '')).join('\n') : String(raw ?? '');
        let key = null;
        for (const cand of [`answer${qid}`, `answerEditor${qid}`, `answer${qid}1`, `answerEditor${qid}1`]) {
          if (fields.has(cand)) { key = cand; break; }
        }
        if (!key) key = `answer${qid}`;
        fields.set(key, value);
        fields.set(`answer${qid}`, value);
        continue;
      }
      let value = String(raw ?? '');
      if (q.type === 'judge') {
        const want = value === '错' ? '错' : '对';
        const opt = (q.options || []).find((o) => String(o.text || '').includes(want));
        value = opt ? String(opt.key) : (want === '对' ? 'true' : 'false');
      }
      if (q.type === 'multi') value = [...new Set(value.toUpperCase().replace(/[^A-Z]/g, '').split(''))].sort().join('');
      if (q.type === 'single') value = String(value).toUpperCase().replace(/[^A-Z]/g, '').slice(0, 1);
      const fieldName = `answer${qid}`;
      if (!fields.has(fieldName)) {
        throw new AppError(`章节测验答案字段缺失（第 ${questions.indexOf(q) + 1} 题）`, { code: 'CHAPTER_QUIZ_FIELDS' });
      }
      fields.set(fieldName, value);
    }
    const qids = questions.map((q) => String(q.id));
    fields.set('pyFlag', submit ? '' : '1');
    fields.set('answerwqbid', `${qids.join(',')},`);

    const courseId = fields.get('courseId') || work.courseId || '';
    const classId = fields.get('classId') || work.classId || '';
    const chapterId = fields.get('knowledgeid') || work.chapterId || '';
    const cpi = fields.get('cpi') || work.quiz?.cpi || '';
    if (submit) {
      try {
        const vq = new URLSearchParams({ classId, courseId, knowledgeId: chapterId, cpi });
        const vr = await this.request(`${'https://mooc1.chaoxing.com/mooc-ans'}/work/validate?${vq.toString()}`, {
          referer: page.taskUrl,
          headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json, text/javascript, */*; q=0.01' },
          timeoutMs: 20_000,
        });
        let vd = null;
        try { vd = JSON.parse(vr.text || '{}'); } catch {}
        if (vd && vd.status === 1) {
          throw new AppError('学习通要求重新验证账号后再提交章节测验', { code: 'CHAPTER_QUIZ_VERIFY', status: 400, hint: '请到浏览器完成验证后重试。' });
        }
        if (vd && vd.enc) fields.set('enc', String(vd.enc));
      } catch (err) {
        if (err?.code === 'CHAPTER_QUIZ_VERIFY') throw err;
      }
    }

    let target;
    if (submit) {
      const rawAction = attrCI(form.get(0), 'action') || '/mooc-ans/work/addStudentWorkNewWeb';
      target = new URL(rawAction, page.taskUrl);
      target.searchParams.set('ua', 'pc');
      target.searchParams.set('formType', 'post');
      target.searchParams.set('saveStatus', '1');
      target.searchParams.set('version', '1');
    } else {
      target = new URL('https://mooc1.chaoxing.com/mooc-ans/work/addStudentWorkNew');
      target.searchParams.set('_classId', classId);
      target.searchParams.set('courseid', courseId);
      target.searchParams.set('token', fields.get('enc_work') || '');
      target.searchParams.set('totalQuestionNum', fields.get('totalQuestionNum') || '');
      target.searchParams.set('ua', 'pc');
      target.searchParams.set('formType', 'post');
      target.searchParams.set('saveStatus', '1');
      target.searchParams.set('version', '1');
      target.searchParams.set('tempsave', '1');
    }

    const body = [...fields.entries()]
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v ?? '')}`)
      .join('&');
    const post = await this.request(target.toString(), {
      method: 'POST',
      referer: page.taskUrl,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest',
        Accept: 'application/json, text/javascript, */*; q=0.01',
      },
      body,
      timeoutMs: 45_000,
    });
    let data = null;
    try { data = JSON.parse(post.text || '{}'); } catch {
      throw new AppError('章节测验提交接口返回了无法识别的内容', {
        code: 'CHAPTER_QUIZ_BAD_RESPONSE',
        hint: `HTTP ${post.status}，返回片段：${String(post.text || '').slice(0, 140)}`,
      });
    }
    const ok = post.status < 400 && (data?.status === true || data?.status === 1 || data?.status === '1' || data?.success === true || Number(data?.code) === 1);
    if (!ok) {
      const msg = data?.msg || data?.message || data?.error || JSON.stringify(data).slice(0, 180);
      if (post.status === 401 || /登录/.test(String(msg))) {
        throw new AppError('学习通登录态已失效，请重新登录', { code: 'CX_SESSION_EXPIRED', status: 401 });
      }
      throw new AppError(`章节测验${submit ? '提交' : '保存'}失败：${String(msg).slice(0, 200)}`, {
        code: submit ? 'CHAPTER_QUIZ_SUBMIT_FAILED' : 'CHAPTER_QUIZ_SAVE_FAILED',
        hint: '答案已保留在题目详情里，可以复制后到学习通手动作答。',
      });
    }
    if (submit) {
      // 提交接口返回成功只表示作答已写入；必须回查测验页。
      // 成绩低于及格线时学习通仍显示“未达到及格线，请重做”，不能标成已完成。
      let verdict = null;
      try { verdict = await this.probeChapterQuizStatus(work); }
      catch (err) { if (err?.code === 'CX_SESSION_EXPIRED') throw err; }
      if (verdict?.known && verdict.completed === false && verdict.status === '待重做') {
        throw new AppError('章节测验未达到及格线，需要重做', {
          code: 'CHAPTER_QUIZ_NOT_PASSED', status: 400,
          hint: '学习通显示“未达到及格线，请重做”。这次不算完成，作业会保留为未完成，可再次运行。',
        });
      }
    }
    return { ok: true, mode: submit ? 'submit' : 'save', data };
  }

  async saveChapterQuizWork(work, { answers }) {
    return this.saveChapterQuiz(work, { answers }, { submit: false });
  }

  async submitChapterQuizWork(work, { answers }) {
    return this.saveChapterQuiz(work, { answers }, { submit: true });
  }

  async saveWork(work, { answers }) {
    return this.postWork(work, answers, { submit: false });
  }

  async submitWork(work, { answers }) {
    return this.postWork(work, answers, { submit: true });
  }
}

function extractBalancedAfter(text, marker) {
  const src = String(text || '');
  const markerText = String(marker || '').replace(/=\s*$/, '');
  const re = new RegExp(markerText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*=\\s*', 'g');
  let start = -1;
  let mm;
  while ((mm = re.exec(src))) {
    const pos = mm.index + mm[0].length;
    if (src[pos] === '{') { start = pos; break; }
  }
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < src.length; i++) {
    const ch = src[i];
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
      if (depth === 0) {
        try { return JSON.parse(src.slice(start, i + 1)); } catch { return null; }
      }
    }
  }
  return null;
}

export function parseChapterListHtml(html) {
  const $ = cheerio.load(html || '');
  const chapters = [];
  const seen = new Set();
  $('.chapter_item').each((_, el) => {
    const onclick = attrCI(el, 'onclick');
    const m = onclick.match(/toOld\(\s*'(\d+)'\s*,\s*'(\d+)'\s*,\s*'(\d+)'\s*,/);
    if (!m || seen.has(m[2])) return;
    seen.add(m[2]);
    const $el = $(el);
    const section = cleanText($el.find('.catalog_sbar').first().text());
    let name = cleanText($el.find('.catalog_name').first().text());
    if (!name) name = cleanText(attrCI(el, 'title'));
    if (section && name.startsWith(section)) name = name.slice(section.length).trim();
    const title = section ? `${section} ${name}` : name;
    const unfin = parseInt(cleanText($el.find('.catalog_points_yi').first().text()), 10) || 0;
    chapters.push({
      courseId: m[1],
      chapterId: m[2],
      classId: m[3],
      section,
      title: title || cleanText(attrCI(el, 'title')),
      unfin,
    });
  });
  return chapters;
}

const QUIZ_TYPE_MAP = { 0: 'single', 1: 'multi', 2: 'blank', 3: 'judge', 4: 'short' };
const QUIZ_TYPE_NAME = { single: '单选题', multi: '多选题', blank: '填空题', judge: '判断题', short: '简答题' };

export function parseChapterQuizHtml(html, fontMap = {}) {
  const $ = cheerio.load(html || '');
  const title = cleanText($('.ceyan_name h3').first().text());
  const statusText = cleanText($('.testTit_status').first().text());
  const questions = [];
  $('.singleQuesId').each((_, el) => {
    const $q = $(el);
    const qid = String(attrCI(el, 'data') || '').trim();
    if (!qid) return;
    const $timu = $q.find('.TiMu').first();
    const tcode = String(attrCI($timu.get(0), 'data') || '').trim();
    let type = QUIZ_TYPE_MAP[tcode] || '';
    if (!type) {
      const st = String(attrCI($q.find('[id^="answertype"]').first().get(0), 'value') || '').trim();
      type = QUIZ_TYPE_MAP[st] || 'short';
    }
    const $title = $q.find('.Zy_TItle').first().clone();
    $title.find('i').first().remove();
    let stem = htmlToPlainText($title.html() || $title.text());
    stem = applyFontMap(stem, fontMap)
      .replace(/^\s*\d+\s*[.、．]?\s*/, '')
      .replace(/【[^】]{1,12}】\s*/g, '')
      .trim();

    const options = [];
    const $ul = $q.find('ul.Zy_ulTop').first().length ? $q.find('ul.Zy_ulTop').first() : $q.find('ul').first();
    $ul.find('li').each((i, li) => {
      const $li = $(li);
      const $num = $li.find('.num_option, .num_option_dx').first();
      let key = String(attrCI($num.get(0), 'data') || attrCI(li, 'data') || '').trim();
      if (!key) key = String.fromCharCode(65 + i);
      let text = cleanText($li.find('a.after').first().text());
      if (!text) text = cleanText(String(attrCI(li, 'aria-label') || '').replace(/选择$/, '').replace(/^[A-Za-z]\s*/, ''));
      if (!text) text = cleanText($li.text()).replace(/^[A-Za-z][.、．]?\s*/, '');
      text = applyFontMap(text, fontMap);
      if (type === 'judge') {
        if (/^(对|正确|true)$/i.test(text)) key = key || 'true';
        else if (/^(错|错误|false)$/i.test(text)) key = key || 'false';
      }
      options.push({ key, text });
    });
    if (!options.length && type === 'judge') {
      options.push({ key: 'true', text: '对' }, { key: 'false', text: '错' });
    }
    let blankCount = 0;
    $q.find('input[name^="tiankongsize"]').each((__, inputEl) => {
      const n = parseInt(attrCI(inputEl, 'value'), 10);
      if (Number.isFinite(n)) blankCount = Math.max(blankCount, n);
    });
    if (!blankCount && type === 'blank') {
      const re = new RegExp(`id=["']answerEditor${qid}(\\d+)["']`, 'gi');
      let em;
      while ((em = re.exec(html || ''))) blankCount = Math.max(blankCount, parseInt(em[1], 10));
      blankCount = blankCount || 1;
    }
    questions.push({
      id: qid,
      qid,
      type,
      typeName: QUIZ_TYPE_NAME[type] || '题目',
      stem: stem || '（题干为空）',
      options,
      blankCount,
      hasImage: $q.find('img').length > 0,
    });
  });
  return { title, statusText, questions };
}

function payloadReferer(course) {
  return course.entryUrl || CX_HOME;
}

function normalizeClassName(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

export function parseCourseCards(html, host = 'https://mooc1.chaoxing.com') {
  const src = String(html || '');
  const out = [];
  const seen = new Set();
  const liRe = /<li\b[^>]*>/gi;
  const marks = [];
  let m;
  while ((m = liRe.exec(src))) {
    const tag = m[0];
    const cls = (tag.match(/\bclass\s*=\s*["']([^"']*)["']/i) || [])[1] || '';
    if (cls.split(/\s+/).includes('course')) marks.push({ start: m.index, end: liRe.lastIndex });
  }
  for (let i = 0; i < marks.length; i++) {
    const start = marks[i].start;
    const tag = src.slice(start, marks[i].end);
    const chunkEnd = i + 1 < marks.length ? marks[i + 1].start : Math.min(src.length, marks[i].end + 7000);
    const chunk = src.slice(marks[i].end, chunkEnd);
    const attr = (name) => (tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i')) || [])[1] || '';
    const courseId = attr('courseId') || attr('courseid');
    const classId = attr('clazzId') || attr('clazzid');
    const cpi = attr('personId') || attr('cpi');
    if (!courseId) continue;
    const dedupe = `${courseId}_${classId}`;
    if (seen.has(dedupe)) continue;
    const $c = cheerio.load(`<div id="__cc">${chunk}</div>`);
    let name = cleanText($c('.course-name').first().text() || $c('.overHidden2').first().text() || '');
    if (!name) name = normalizeClassName($c('dd[title]').attr('title') || $c('a[title]').attr('title') || '');
    let entryUrl = $c('a[href*="stucoursemiddle"]').first().attr('href') || '';
    entryUrl = decodeEntities(entryUrl);
    if (entryUrl && !/^https?:/i.test(entryUrl)) {
      try { entryUrl = new URL(entryUrl, host).toString(); } catch {}
    }
    if (!entryUrl) {
      entryUrl = `${host}/mooc-ans/visit/stucoursemiddle?courseid=${courseId}&clazzid=${classId}&vc=1&cpi=${cpi}&ismooc2=1&v=2`;
    }
    seen.add(dedupe);
    out.push({ name: name.replace(/\s+/g, ' ').trim(), courseId, classId, cpi, enc: '', entryUrl });
  }
  return out;
}

function cleanWorkName(text) {
  return cleanText(String(text || '').replace(/\s+/g, ' '));
}

export function guessKindFromName(name) {
  const n = String(name || '');
  if (/(附件|上传|提交文件|文件作业|大作业|报告)/.test(n)) return 'attach';
  return 'unknown';
}

export function kindLabel(kind) {
  return { quiz: '客观题', subjective: '主观题', mixed: '混合题', attach: '附件题', unknown: '待识别' }[kind] || '作业';
}

export function parseWorkListHtml(html, baseUrl = 'https://mooc1.chaoxing.com/', course = {}) {
  const src = String(html || '');
  const $ = cheerio.load(src || '<div></div>');
  const out = [];
  const seen = new Set();
  $('li').each((_, li) => {
    const onclick = attrCI(li, 'onclick');
    if (!/goTask\s*\(\s*this\b/i.test(onclick)) return;
    const $li = $(li);
    let url = attrCI(li, 'data') || '';
    if (!url) url = $li.find('a[href*="workId="]').first().attr('href') || '';
    url = decodeEntities(url);
    if (!url) return;
    let abs = url;
    try { abs = new URL(url, baseUrl).toString(); } catch { return; }
    const workId = (abs.match(/[?&]workId=(\d+)/i) || [])[1] || '';
    if (!workId || seen.has(workId)) return;
    const answerId = (abs.match(/[?&]answerId=(\d+)/i) || [])[1] || '';
    let name = cleanWorkName($li.find('.overHidden2').first().text());
    const aria = attrCI(li, 'aria-label');
    if (!name && aria) name = cleanWorkName(aria.split(';')[0]);
    if (!name) name = cleanWorkName($li.find('a').first().attr('title') || $li.find('p, h3, h4').first().text());
    const status = cleanWorkName($li.find('.status').first().text()) || cleanWorkName((aria.split(';')[1] || ''));
    const fullText = cleanWorkName($li.text());
    const timeText = cleanWorkName($li.find('.time, .endTime').first().text()) || fullText;
    const leftMatch = timeText.match(/剩余\s*([0-9]+\s*(?:天|小时|分钟|秒)[^<\n]*)/);
    const left = leftMatch ? leftMatch[1].trim() : (/已截止|已结束|已过期/.test(timeText) ? '已截止' : '');
    const kind = guessKindFromName(name);
    const statusText = status || '未知状态';
    const completed = /已完成|已提交|已批阅|待批阅|已批改/.test(statusText);
    const expired = /已截止|已结束|已过期/.test(left) || /已截止|已过期/.test(statusText);
    seen.add(workId);
    out.push({
      id: `cx-${course.courseId || 'c'}-${workId}`,
      workId,
      name: name || `作业 ${workId}`,
      kind,
      typeLabel: kindLabel(kind),
      status: statusText,
      leftText: left,
      completed,
      expired,
      answerId,
      url: abs,
      source: 'real',
      courseId: course.courseId || '',
      classId: course.classId || '',
      cpi: course.cpi || '',
      courseName: course.name || '',
    });
  });
  return out;
}

function inferQuestionType({ typename = '', options = [], blankCount = 0, ansType = '' }) {
  const t = String(typename || '').replace(/[\s()（）]/g, '');
  if (/单选/.test(t)) return 'single';
  if (/多选|不定项/.test(t)) return 'multi';
  if (/判断/.test(t)) return 'judge';
  if (/填空/.test(t)) return 'blank';
  if (/简答|论述|名词解释|计算|思考|翻译|写作|编程|问答|材料|案例|分析|设计|实验|其他|综合/.test(t)) return 'short';
  if (/附件|上传/.test(t)) return 'attach';
  const at = String(ansType);
  if (at === '0' || at === '1') return options.length > 1 ? 'single' : 'single';
  if (options.length && blankCount === 0) return 'single';
  if (blankCount > 0) return 'blank';
  return 'short';
}

export function parseQuestionsFromHtml(html) {
  const src = String(html || '');
  const $ = cheerio.load(src || '<div></div>');
  const out = [];
  $('.questionLi').each((_, el) => {
    const $el = $(el);
    const qid = String(attrCI(el, 'data') || attrCI(el, 'id').replace(/^question/, '')).trim();
    if (!qid) return;
    const typenameRaw = attrCI(el, 'typename') || attrCI(el, 'typname') || cleanText($el.find('.colorShallow').first().text());
    const typename = String(typenameRaw).replace(/[()（）]/g, '').trim();

    let stem = '';
    const $h3 = $el.find('h3').first();
    if ($h3.length) {
      const clone = $h3.clone();
      clone.find('.colorShallow').remove();
      stem = htmlToPlainText(clone.html() || clone.text());
    }
    if (!stem) {
      const $qt = $el.find('.qtContent').first();
      if ($qt.length) stem = htmlToPlainText($qt.html() || $qt.text());
    }
    stem = stem.replace(/^\s*\d+\s*[.、．]\s*/, '').replace(/^\s*[一二三四五六七八九十]+\s*[.、．]\s*/, '').trim();

    const options = [];
    $el.find('.answerBg').each((__, optEl) => {
      const $o = $(optEl);
      let key = attrCI(optEl, 'data');
      const $num = $o.find('.num_option').first();
      if (!key && $num.length) key = attrCI($num.get(0), 'data') || cleanText($num.text());
      key = String(key || '').trim().match(/^[A-Za-z]/)?.[0]?.toUpperCase() || '';
      let text = '';
      const $ap = $o.find('.answer_p').first();
      if ($ap.length) text = htmlToPlainText($ap.html() || $ap.text());
      if (!text) {
        const aria = attrCI(optEl, 'aria-label');
        text = cleanText(aria.replace(/^[A-Za-z]\s*/, '').replace(/选择$/, ''));
      }
      if (!text) text = cleanText($o.text()).replace(/^[A-Za-z][.、．]?\s*/, '');
      if (key || text) options.push({ key: key || String.fromCharCode(65 + options.length), text });
    });
    if (!options.length) {
      $el.find('.mark_letter li').each((__, liEl) => {
        const text = cleanText($(liEl).text());
        const m = text.match(/^([A-Za-z])\s*[.、:：]?\s*(.*)$/s);
        if (m) options.push({ key: m[1].toUpperCase(), text: cleanText(m[2]) });
      });
    }

    let blankCount = 0;
    $el.find('input[name^="tiankongsize"]').each((__, inputEl) => {
      const n = parseInt(attrCI(inputEl, 'value'), 10);
      if (Number.isFinite(n)) blankCount = Math.max(blankCount, n);
    });
    if (!blankCount) {
      const re = new RegExp(`id\\s*=\\s*["']answerEditor${qid}(\\d+)["']`, 'gi');
      let em;
      while ((em = re.exec(src))) blankCount = Math.max(blankCount, parseInt(em[1], 10));
    }

    const ansType = (src.match(new RegExp(`id\\s*=\\s*["']answertype${qid}["'][^>]*value\\s*=\\s*["']([^"']*)["']`, 'i')) || [])[1] || '';
    const type = inferQuestionType({ typename, options, blankCount, ansType });
    const hasImage = $el.find('img').length > 0;
    const latex = /ans-latex-moudle|ans-formula-moudle/i.test($el.html() || '');
    if (!stem && hasImage) stem = '（题干为图片，当前文字接口无法读取图片内容）';
    out.push({
      id: qid,
      qid,
      type,
      typeName: typename || ({ single: '单选题', multi: '多选题', judge: '判断题', blank: '填空题', short: '简答题', attach: '附件题' }[type] || '题目'),
      stem,
      options,
      blankCount: blankCount || (type === 'blank' ? 1 : 0),
      hasImage,
      latex,
    });
  });
  return out;
}

export function computeKind(questions, html = '') {
  const hasAttachType = questions.some((q) => q.type === 'attach');
  const hasObjective = questions.some((q) => ['single', 'multi', 'judge', 'blank'].includes(q.type));
  const hasSubjective = questions.some((q) => ['short', 'other', 'attach'].includes(q.type));
  const htmlHasUpload = /edui-for-attachment_new|type\s*=\s*["']file["']|上传附件|insertCloud/i.test(String(html || ''));
  if (htmlHasUpload || (hasAttachType && (hasObjective || hasSubjective))) return 'mixed';
  if (hasObjective && hasSubjective) return 'mixed';
  if (hasSubjective) return 'subjective';
  if (hasObjective) return 'quiz';
  return 'unknown';
}

export default ChaoxingClient;
