import test from 'node:test';
import assert from 'node:assert/strict';
import { ChaoxingClient } from '../src/cx.mjs';

const QUIZ_HTML = `
  <form id="form1" method="post" action="/mooc-ans/work/addStudentWorkNewWeb?_classId=c2&courseid=c1&token=tk&totalQuestionNum=tq&workid=w1&cpi=cp&jobid=work-j1&knowledgeid=ch1">
    <input type="hidden" name="courseId" value="c1">
    <input type="hidden" name="classId" value="c2">
    <input type="hidden" name="knowledgeid" value="ch1">
    <input type="hidden" name="cpi" value="cp">
    <input type="hidden" name="enc_work" value="tk">
    <input type="hidden" name="totalQuestionNum" value="tq">
    <input type="hidden" name="answerwqbid" value="">
    <input type="hidden" name="pyFlag" value="">
    <input type="hidden" name="answer100" value="">
    <input type="hidden" name="answertype100" value="0">
    <input type="hidden" name="answer101" value="">
    <input type="hidden" name="answertype101" value="3">
    <input type="hidden" name="answer102" value="">
    <input type="hidden" name="answertype102" value="1">
  </form>`;

const parsed = {
  title: '章节测验',
  statusText: '待完成',
  questions: [
    { id: '100', type: 'single', typeName: '单选题', stem: 'x', options: [{ key: 'A', text: '甲' }, { key: 'B', text: '乙' }], blankCount: 0 },
    { id: '101', type: 'judge', typeName: '判断题', stem: 'y', options: [{ key: 'true', text: '对' }, { key: 'false', text: '错' }], blankCount: 0 },
    { id: '102', type: 'multi', typeName: '多选题', stem: 'z', options: [{ key: 'A', text: '甲' }, { key: 'B', text: '乙' }, { key: 'C', text: '丙' }], blankCount: 0 },
  ],
};

function mockClient() {
  const client = new ChaoxingClient({ cookies: [] });
  const calls = [];
  client.fetchChapterQuizPage = async () => ({ html: QUIZ_HTML, parsed, taskUrl: 'https://mooc1.chaoxing.com/mooc-ans/work/doHomeWorkNew?x=1' });
  client.request = async (url, opts = {}) => {
    calls.push({ url, method: opts.method || 'GET', body: opts.body || '' });
    if (String(url).includes('/work/validate')) return { status: 200, url, text: '{"status":0}', headers: new Map() };
    return { status: 200, url, text: '{"status":true,"url":"/done"}', headers: new Map() };
  };
  return { client, calls };
}

const WORK = { courseId: 'c1', classId: 'c2', chapterId: 'ch1', quiz: { cpi: 'cp' } };
const ANSWERS = [
  { id: '100', type: 'single', answer: 'A' },
  { id: '101', type: 'judge', answer: '对' },
  { id: '102', type: 'multi', answer: 'CA' },
];

test('saveChapterQuiz builds a draft request with filled answers', async () => {
  const { client, calls } = mockClient();
  const result = await client.saveChapterQuiz(WORK, { answers: ANSWERS }, { submit: false });
  assert.equal(result.mode, 'save');
  const post = calls.find((c) => c.method === 'POST');
  assert.ok(post);
  assert.match(post.url, /\/mooc-ans\/work\/addStudentWorkNew\?/);
  assert.match(post.url, /tempsave=1/);
  assert.match(post.url, /token=tk/);
  const body = new URLSearchParams(post.body);
  assert.equal(body.get('answer100'), 'A');
  assert.equal(body.get('answer101'), 'true');
  assert.equal(body.get('answer102'), 'AC');
  assert.equal(body.get('pyFlag'), '1');
  assert.equal(body.get('answerwqbid'), '100,101,102,');
});

test('submitChapterQuiz calls validate and posts to addStudentWorkNewWeb', async () => {
  const { client, calls } = mockClient();
  const result = await client.saveChapterQuiz(WORK, { answers: ANSWERS }, { submit: true });
  assert.equal(result.mode, 'submit');
  const validate = calls.find((c) => c.url.includes('/work/validate'));
  assert.ok(validate);
  const post = calls.find((c) => c.method === 'POST');
  assert.match(post.url, /\/mooc-ans\/work\/addStudentWorkNewWeb\?/);
  assert.doesNotMatch(post.url, /tempsave=1/);
  const body = new URLSearchParams(post.body);
  assert.equal(body.get('pyFlag'), '');
  assert.equal(body.get('answer101'), 'true');
});

test('saveChapterQuiz fills a blank editor field and its fallback answer field', async () => {
  const { client, calls } = mockClient();
  client.fetchChapterQuizPage = async () => ({
    html: `<form id="form1" method="post" action="/mooc-ans/work/addStudentWorkNewWeb?_classId=c2&courseid=c1">
      <input type="hidden" name="courseId" value="c1"><input type="hidden" name="classId" value="c2">
      <input type="hidden" name="knowledgeid" value="ch1"><input type="hidden" name="cpi" value="cp">
      <input type="hidden" name="enc_work" value="tk"><input type="hidden" name="totalQuestionNum" value="tq">
      <input type="hidden" name="answerwqbid" value=""><input type="hidden" name="pyFlag" value="">
      <input type="hidden" name="tiankongsize405872468" value="1">
      <textarea name="answerEditor4058724681"></textarea>
      <input type="hidden" name="answertype405872468" value="2">
    </form>`,
    parsed: { title: '第15讲', statusText: '待完成', questions: [
      { id: '405872468', type: 'blank', typeName: '填空题', stem: '填空', options: [], blankCount: 1 },
    ] },
    taskUrl: 'https://mooc1.chaoxing.com/mooc-ans/work/doHomeWorkNew?x=1',
  });
  const result = await client.saveChapterQuiz(WORK, { answers: [{ id: '405872468', type: 'blank', answer: ['主线'] }] }, { submit: false });
  assert.equal(result.mode, 'save');
  const post = calls.find((c) => c.method === 'POST');
  const body = new URLSearchParams(post.body);
  assert.equal(body.get('answerEditor4058724681'), '主线');
  assert.equal(body.get('answer405872468'), '主线');
  assert.equal(body.get('tiankongsize405872468'), '1');
  assert.equal(body.get('pyFlag'), '1');
});

test('saveChapterQuiz fills a short-answer field without treating it as unsupported', async () => {
  const { client, calls } = mockClient();
  client.fetchChapterQuizPage = async () => ({
    html: `<form id="form1" method="post" action="/mooc-ans/work/addStudentWorkNewWeb?_classId=c2&courseid=c1">
      <input type="hidden" name="courseId" value="c1"><input type="hidden" name="classId" value="c2">
      <input type="hidden" name="knowledgeid" value="ch1"><input type="hidden" name="cpi" value="cp">
      <input type="hidden" name="enc_work" value="tk"><input type="hidden" name="totalQuestionNum" value="tq">
      <input type="hidden" name="answerwqbid" value=""><input type="hidden" name="pyFlag" value="">
      <input type="hidden" name="answer200" value=""><input type="hidden" name="answertype200" value="4">
    </form>`,
    parsed: { title: '简答', statusText: '待完成', questions: [
      { id: '200', type: 'short', typeName: '简答题', stem: '简答', options: [], blankCount: 0 },
    ] },
    taskUrl: 'https://mooc1.chaoxing.com/mooc-ans/work/doHomeWorkNew?x=1',
  });
  const result = await client.saveChapterQuiz(WORK, { answers: [{ id: '200', type: 'short', answer: '要点一；要点二' }] }, { submit: false });
  assert.equal(result.mode, 'save');
  const post = calls.find((c) => c.method === 'POST');
  const body = new URLSearchParams(post.body);
  assert.equal(body.get('answer200'), '要点一；要点二');
});

test('saveChapterQuiz still stops when a required answer is missing', async () => {
  const { client, calls } = mockClient();
  await assert.rejects(
    () => client.saveChapterQuiz(WORK, { answers: [{ id: '100', type: 'single', answer: 'A' }] }, { submit: false }),
    (err) => err.code === 'CHAPTER_QUIZ_INCOMPLETE'
  );
  assert.equal(calls.filter((c) => c.method === 'POST').length, 0);
});
