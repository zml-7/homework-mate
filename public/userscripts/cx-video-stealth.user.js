// ==UserScript==
// @name         课程视频进度助手
// @namespace    local.cx.video.helper
// @version      3.0.1
// @description  官方1x自动播放；自动答视频弹题并续播；不修改播放器计时，学习通进度可正常记录
// @match        *://*.chaoxing.com/*
// @match        *://*.chaoxing.cn/*
// @run-at       document-start
// @grant        GM_xmlhttpRequest
// @connect      127.0.0.1
// @connect      localhost
// @updateURL    http://127.0.0.1:8765/userscripts/cx-video-stealth.user.js
// @downloadURL  http://127.0.0.1:8765/userscripts/cx-video-stealth.user.js
// ==/UserScript==

/* 弹题选择器与流程参考：https://github.com/hanxing0432/learn_supernova_explosion (GPL-3.0) */
(function () {
  'use strict';
  if (window.__cxVideoAutoV3) return;
  try { window.__cxVideoAutoV3 = true; } catch (e) {}

  var CFG = {
    TICK_MS: 400,
    AI_ENDPOINT: 'http://127.0.0.1:8765/api/video/answer',
    MAX_ROUNDS: 6,
    MAX_TOTAL_ROUNDS: 24,
    WAIT_RESULT_MS: 4500,
    NEXT_DELAY_MS: 6000,
    PLAY_RETRY_MS: 1200,
    NEXT_SELECTORS: [
      '#prevNextFocusNext', '.prev_next .next', '.orientationright', '.nextChapter',
      'a[title="下一节"]', 'a[title="下一个"]', '.lockNext', '.next-btn', '.nextChapterBtn'
    ],
    QUIZ_BOX: ['.ans-videoquiz', '#videoquiz', '.ans-videoquiz-wrap', '.videoquiz-box', '.ans-videoquiz-container', '.tkTopic', '.ans-job-video-quiz'],
    QUIZ_TITLE: ['.tkTopic_title', '.tkTopic-title', '.topic_title', '.ans-videoquiz-title'],
    QUIZ_OPTION: ['.ans-videoquiz-opt', '.ans-videoquiz-options li', '.videoquiz-opt'],
    QUIZ_SUBMIT: ['#videoquiz-submit', '.ans-videoquiz-btn', '.videoquiz-submit'],
    QUIZ_RIGHT: ['#spanHas', '.spanHas'],
    QUIZ_WRONG: ['#spanNot', '#spanNotBack', '.spanNot'],
    QUIZ_CONTINUE: ['.ans-videoquiz-continue', '#videoquiz-continue', '.continueStudy', '.continue-learn'],
    MANUAL_GATE: [
      '.questionLi', '.examLayer', '.popup-question', '.popupQuestion', '#questionBox',
      '.questionWrap', '.video-question', '.videoQuestion', '.quiz-popup', '.question-panel',
      '.vjs-question', '.ant-modal-wrap .questionLi', '.subjectivity-question'
    ]
  };

  var state = {
    busy: false,
    mark: '',
    tried: [],
    rounds: 0,
    totalRounds: 0,
    aiDownUntil: 0,
    lastContinueAt: 0,
    lastNextAt: 0,
    lastPlayAt: 0,
    lastQuizAt: 0,
    lastResult: '',
    lastError: ''
  };

  function now() { return Date.now(); }
  function sleep(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }
  function oneLine(text) { return String(text == null ? '' : text).replace(/\u200b/g, '').replace(/\s+/g, ' ').trim(); }
  function qsa(sel, root) {
    try { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); } catch (e) { return []; }
  }
  function qa(sel, root) {
    try { return (root || document).querySelector(sel); } catch (e) { return null; }
  }
  function visible(el) {
    try {
      if (!el || !el.getClientRects) return false;
      if (el.offsetWidth || el.offsetHeight || el.getClientRects().length) return true;
      var cs = window.getComputedStyle && window.getComputedStyle(el);
      return Boolean(cs && cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0');
    } catch (e) { return false; }
  }
  function firstVisible(selectors, root) {
    for (var i = 0; i < selectors.length; i++) {
      var nodes = qsa(selectors[i], root);
      for (var j = 0; j < nodes.length; j++) if (visible(nodes[j])) return nodes[j];
    }
    return null;
  }
  function clickEl(el) {
    if (!el) return false;
    try { el.click(); return true; } catch (e) { return false; }
  }
  function findByText(texts, root, maxLen, tags) {
    var list = qsa(tags || 'a,button,[role="button"],input[type="button"],div,span', root);
    var best = null;
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      if (!visible(el)) continue;
      var t = oneLine(el.innerText || el.value || '');
      if (!t || t.length > (maxLen || 10)) continue;
      for (var j = 0; j < texts.length; j++) {
        if (t === texts[j] || t.indexOf(texts[j]) >= 0) {
          if (!best || t.length < oneLine(best.innerText || best.value || '').length) best = el;
          break;
        }
      }
    }
    return best;
  }
  function findQuizBox() {
    for (var i = 0; i < CFG.QUIZ_BOX.length; i++) {
      var nodes = qsa(CFG.QUIZ_BOX[i]);
      for (var j = 0; j < nodes.length; j++) if (visible(nodes[j])) return nodes[j];
    }
    var t = firstVisible(CFG.QUIZ_TITLE);
    return t ? (t.closest('div,section') || t.parentElement) : null;
  }
  function progressTextClean(text) {
    return oneLine(text).replace(/共\s*\d+\s*题[，,、]?\s*已答对\s*\d+\s*题/g, ' ').trim();
  }
  function resultOf(box) {
    box = box || document;
    var right = firstVisible(CFG.QUIZ_RIGHT, box);
    if (right && oneLine(right.innerText || right.textContent || '').length) return 'right';
    var wrong = firstVisible(CFG.QUIZ_WRONG, box);
    if (wrong && oneLine(wrong.innerText || wrong.textContent || '').length) return 'wrong';
    var text = progressTextClean((box.innerText || box.textContent || '').slice(0, 500));
    if (/回答正确|答对了/.test(text)) return 'right';
    if (/回答错误|答错了|回答不正确/.test(text)) return 'wrong';
    return null;
  }
  function typeFromText(text, inputs) {
    var t = String(text || '');
    if (/【\s*(多选|多项选择|不定项)/.test(t) || /多选题/.test(t)) return 'multi';
    if (/【\s*判断/.test(t) || /判断题/.test(t)) return 'judge';
    if (/【\s*单选/.test(t) || /单选题/.test(t)) return 'single';
    if (inputs && inputs.length) {
      if (inputs.some(function (i) { return i.type === 'checkbox'; })) return 'multi';
      if (inputs.some(function (i) { return i.type === 'text'; })) return 'fill';
      return 'single';
    }
    return 'unknown';
  }
  function labelFromInput(input, index) {
    var v = input && input.getAttribute ? String(input.getAttribute('value') || '').trim() : '';
    if (/^[A-Z]$/i.test(v)) return v.toUpperCase();
    var m = v.match(/([A-Z])$/i);
    if (m && v.length <= 3) return m[1].toUpperCase();
    return String.fromCharCode(65 + index);
  }
  function parseOptions(box) {
    var seen = [];
    function add(el) {
      if (!el) return;
      var lis = qsa('li', el).filter(function (li) { return !!qa('input[type="radio"],input[type="checkbox"]', li); });
      var hasOwnInput = !!qa('input[type="radio"],input[type="checkbox"]', el);
      if (!hasOwnInput && lis.length) lis.forEach(add);
      else if (seen.indexOf(el) < 0) seen.push(el);
    }
    CFG.QUIZ_OPTION.forEach(function (sel) { qsa(sel, box).forEach(add); });
    if (!seen.length) qsa('li', box).filter(function (li) { return !!qa('input[type="radio"],input[type="checkbox"]', li); }).forEach(add);
    var out = [];
    seen.forEach(function (el, idx) {
      var input = (el && el.matches && el.matches('input[type="radio"],input[type="checkbox"]')) ? el : qa('input[type="radio"],input[type="checkbox"]', el);
      if (!input) input = qa('input[type="radio"],input[type="checkbox"]', el);
      var raw = oneLine(el.innerText || el.textContent || '');
      if (!raw) return;
      var label = '';
      var text = raw;
      var prefix = raw.match(/^\s*[\(（]?\s*([A-Z])\s*[\)）]?\s*[、.．:：,，)）]\s*/i);
      if (prefix) {
        label = prefix[1].toUpperCase();
        text = oneLine(raw.slice(prefix[0].length));
      }
      if (!label && el.getAttribute && el.getAttribute('aria-label')) {
        var aria = oneLine(el.getAttribute('aria-label'));
        var am = aria.match(/^\s*([A-Z])\s*[、.．:：,，\s]/i);
        if (am) { label = am[1].toUpperCase(); text = oneLine(aria.slice(am[0].length)).replace(/选择$/, '').trim(); }
      }
      if (!label) label = labelFromInput(input, idx);
      if (!text) return;
      out.push({ label: label, text: text, el: el, input: input || null });
    });
    return out;
  }
  function parseQuiz(box) {
    if (!box) return null;
    var titleEl = firstVisible(CFG.QUIZ_TITLE, box);
    var rawTitle = titleEl ? oneLine(titleEl.innerText || titleEl.textContent || '') : progressTextClean((box.innerText || box.textContent || '').slice(0, 220));
    rawTitle = progressTextClean(rawTitle);
    var options = parseOptions(box);
    if (!options.length) return null;
    var inputs = qsa('input[type="radio"],input[type="checkbox"]', box);
    var type = typeFromText(rawTitle, inputs);
    var submit = firstVisible(CFG.QUIZ_SUBMIT, box) || findByText(['提交', '确定', '回答'], box, 8);
    return {
      box: box,
      title: rawTitle,
      type: type,
      typeText: { single: '单选题', multi: '多选题', judge: '判断题', fill: '填空题', text: '简答题', unknown: '题目' }[type] || '题目',
      options: options,
      submit: submit,
      result: resultOf(box),
      mark: type + '|' + rawTitle + '|' + options.map(function (o) { return o.label + ':' + o.text; }).join('|')
    };
  }
  function optionSelected(o) {
    try {
      if (o.input && o.input.checked) return true;
      var cls = String((o.el && o.el.className) || '');
      if (/(^|[\s_-])(cur|active|selected|checked|choosed|choose|on)([\s_-]|$)/i.test(cls)) return true;
      if (o.el && o.el.getAttribute && /true|1/.test(String(o.el.getAttribute('aria-checked') || ''))) return true;
      return false;
    } catch (e) { return false; }
  }
  function clickOption(o) {
    if (!o) return;
    if (o.input) {
      if (!o.input.checked) clickEl(o.input);
      if (!o.input.checked) clickEl(o.el);
    } else if (!optionSelected(o)) {
      clickEl(o.el);
    }
  }
  function clearOption(o) {
    if (!o) return;
    if (o.input) {
      if (o.input.checked) clickEl(o.input);
      if (o.input.checked) clickEl(o.el);
    } else if (optionSelected(o)) {
      clickEl(o.el);
    }
  }
  function applyChoices(q, choices) {
    var want = (choices || []).map(function (c) { return String(c).toUpperCase(); });
    if (!want.length) return false;
    if (q.type === 'multi') {
      q.options.forEach(function (o) {
        if (want.indexOf(String(o.label).toUpperCase()) < 0) clearOption(o);
      });
      q.options.forEach(function (o) {
        if (want.indexOf(String(o.label).toUpperCase()) >= 0) clickOption(o);
      });
    } else {
      var target = q.options.find(function (o) { return String(o.label).toUpperCase() === want[0]; });
      if (target) clickOption(target);
    }
    return true;
  }
  function findContinue(box) {
    var btn = firstVisible(CFG.QUIZ_CONTINUE, box) || firstVisible(CFG.QUIZ_CONTINUE, document);
    if (btn) return btn;
    return findByText(['继续学习', '继续播放', '继续观看'], box || document, 10) || findByText(['继续学习', '继续播放', '继续观看'], document, 10);
  }
  function findNextButton() {
    for (var i = 0; i < CFG.NEXT_SELECTORS.length; i++) {
      var nodes = qsa(CFG.NEXT_SELECTORS[i]);
      for (var j = 0; j < nodes.length; j++) {
        var el = nodes[j];
        if (!visible(el)) continue;
        var disabled = el.disabled || el.getAttribute('aria-disabled') === 'true' ||
          /(^|\s)(disabled|is-disabled)(\s|$)/.test(String(el.className || ''));
        if (!disabled) return el;
      }
    }
    return null;
  }
  function manualGatePresent() {
    for (var i = 0; i < CFG.MANUAL_GATE.length; i++) {
      var nodes = qsa(CFG.MANUAL_GATE[i]);
      for (var j = 0; j < nodes.length; j++) if (visible(nodes[j])) return true;
    }
    var body = document.body;
    if (!body) return false;
    var text = String(body.innerText || '').slice(0, 8000);
    return /拖动滑块|安全验证|请输入验证码|点击完成验证|完成拼图|滑动验证|拖动下方滑块|验证失败|人脸识别|请完成人脸|拍照验证/.test(text);
  }
  function getVideos() {
    return qsa('video');
  }
  function resumeVideos() {
    var t = now();
    if (t - state.lastPlayAt < CFG.PLAY_RETRY_MS) return;
    state.lastPlayAt = t;
    getVideos().forEach(function (v) {
      try {
        if (v.paused && !v.ended) {
          var p = v.play();
          if (p && p.catch) p.catch(function () {});
        }
      } catch (e) {}
    });
  }
  function clickNext() {
    var btn = findNextButton();
    if (btn) { clickEl(btn); return true; }
    return false;
  }
  function maybeNext() {
    var t = now();
    if (t - state.lastNextAt < CFG.NEXT_DELAY_MS) return;
    var ended = getVideos().some(function (v) { try { return v.ended === true; } catch (e) { return false; } });
    if (!ended) return;
    state.lastNextAt = t;
    if (!clickNext()) {
      try { if (window.top && window.top !== window) window.top.postMessage({ cxVideoAutoV3: true, type: 'next' }, '*'); } catch (e) {}
    }
  }
  function fontStyleHtml(box) {
    var style = document.getElementById('cxSecretStyle');
    if (style && style.outerHTML) return style.outerHTML + (box.outerHTML || '');
    return box.outerHTML || '';
  }
  function askAI(q, feedback) {
    var payload = {
      type: q.type,
      title: q.title,
      options: q.options.map(function (o) { return { label: o.label, text: o.text }; }),
      feedback: feedback || [],
      html: fontStyleHtml(q.box)
    };
    var body = JSON.stringify(payload);
    // X浏览器支持 GM_xmlhttpRequest，可跨域访问本机接口；
    // 普通网页 fetch 会被浏览器的本机地址保护拦截，因此优先用 GM 接口。
    if (typeof GM_xmlhttpRequest === 'function') {
      return new Promise(function (resolve, reject) {
        try {
          GM_xmlhttpRequest({
            method: 'POST',
            url: CFG.AI_ENDPOINT,
            headers: { 'Content-Type': 'application/json', 'X-HM-Video': '1' },
            data: body,
            timeout: 50000,
            onload: function (res) {
              var status = Number(res && res.status) || 0;
              var data = {};
              try { data = JSON.parse((res && res.responseText) || '{}'); } catch (e) {}
              if (status < 200 || status >= 300 || !data.ok) {
                reject(new Error((data && data.error) || ('AI HTTP ' + status)));
                return;
              }
              resolve((data.choices || []).map(function (x) { return String(x).toUpperCase(); }));
            },
            onerror: function () { reject(new Error('本机 AI 接口连接失败')); },
            ontimeout: function () { reject(new Error('本机 AI 接口超时')); }
          });
        } catch (e) { reject(e); }
      });
    }
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 50000) : null;
    return fetch(CFG.AI_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-HM-Video': '1' },
      body: body,
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok || !data.ok) throw new Error((data && data.error) || ('AI HTTP ' + res.status));
        return (data.choices || []).map(function (x) { return String(x).toUpperCase(); });
      });
    }).finally(function () { if (timer) clearTimeout(timer); });
  }
  function combos(q) {
    var labels = q.options.map(function (o) { return o.label; });
    if (q.type !== 'multi') return labels.map(function (x) { return [x]; });
    var out = [];
    for (var mask = 1; mask < (1 << labels.length); mask++) {
      var set = [];
      for (var i = 0; i < labels.length; i++) if (mask & (1 << i)) set.push(labels[i]);
      out.push(set);
    }
    out.sort(function (a, b) { return a.length - b.length || a.join('').localeCompare(b.join('')); });
    return out;
  }
  function bruteChoice(q) {
    var all = combos(q);
    for (var i = 0; i < all.length; i++) {
      if (state.tried.indexOf(all[i].join('')) < 0) return all[i];
    }
    return null;
  }
  async function waitResult(box, timeoutMs) {
    var t0 = now();
    while (now() - t0 < timeoutMs) {
      var r = resultOf(box);
      if (r) return r;
      await sleep(140);
    }
    return null;
  }
  async function continueQuiz(q, box) {
    var btn = findContinue(box);
    if (btn) {
      state.lastContinueAt = now();
      clickEl(btn);
      await sleep(500);
    }
    resumeVideos();
  }
  async function handleQuiz(q) {
    if (state.busy) return;
    if (q.mark !== state.mark) {
      state.mark = q.mark;
      state.tried = [];
      state.rounds = 0;
      state.lastResult = '';
    }
    if (q.result === 'right') {
      if (now() - state.lastContinueAt < 900) return;
      state.lastResult = 'right';
      await continueQuiz(q, q.box);
      return;
    }
    if (state.rounds >= CFG.MAX_ROUNDS || state.totalRounds >= CFG.MAX_TOTAL_ROUNDS) return;
    state.busy = true;
    try {
      var choices = null;
      var feedback = state.tried.slice(-6);
      if (now() >= state.aiDownUntil) {
        try {
          var ai = await askAI(q, feedback);
          if (ai && ai.length) {
            ai = ai.filter(function (x) { return q.options.some(function (o) { return String(o.label).toUpperCase() === x; }); });
            if (q.type === 'multi') ai = Array.from(new Set(ai)).sort(); else ai = ai.slice(0, 1);
            if (ai.length && state.tried.indexOf(ai.join('')) < 0) choices = ai;
          }
        } catch (e) {
          state.lastError = String(e && e.message || e);
          state.aiDownUntil = now() + 20000;
        }
      }
      if (!choices) choices = bruteChoice(q);
      if (!choices || !choices.length) {
        state.lastError = state.lastError || 'AI 未返回答案且无可尝试选项';
        return;
      }
      var comboKey = choices.join('');
      applyChoices(q, choices);
      await sleep(260);
      var submit = q.submit || firstVisible(CFG.QUIZ_SUBMIT, q.box) || findByText(['提交', '确定', '回答'], q.box, 8);
      if (submit) clickEl(submit);
      else {
        var cont = findContinue(q.box);
        if (cont) clickEl(cont);
      }
      var result = await waitResult(q.box, CFG.WAIT_RESULT_MS);
      state.lastResult = result || 'unknown';
      state.tried.push(comboKey);
      state.rounds++;
      state.totalRounds++;
      if (result === 'right') {
        state.lastContinueAt = now();
        await continueQuiz(q, q.box);
      } else if (result === 'wrong') {
        await sleep(450);
      } else {
        await sleep(500);
      }
    } catch (e) {
      state.lastError = String(e && e.message || e);
    } finally {
      state.busy = false;
    }
  }
  async function tick() {
    if (state.busy) return;
    var box = findQuizBox();
    if (box) {
      state.lastQuizAt = now();
      var q = parseQuiz(box);
      if (q) {
        await handleQuiz(q);
        return;
      }
      return;
    }
    if (manualGatePresent()) return;
    if (state.lastQuizAt && now() - state.lastQuizAt < 800) return;
    resumeVideos();
    maybeNext();
  }
  function loop() {
    Promise.resolve().then(tick).catch(function (e) { state.lastError = String(e && e.message || e); }).then(function () {
      setTimeout(loop, CFG.TICK_MS);
    });
  }

  if (window.top === window) {
    window.addEventListener('message', function (ev) {
      var d = ev && ev.data;
      if (!d || d.cxVideoAutoV3 !== true || d.type !== 'next') return;
      if (now() - state.lastNextAt < CFG.NEXT_DELAY_MS) return;
      state.lastNextAt = now();
      clickNext();
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { loop(); }, { once: true });
  else loop();
})();
