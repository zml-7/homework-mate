import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ChaoxingClient,
  parseCourseCards,
  parseWorkListHtml,
  parseQuestionsFromHtml,
  computeKind,
  guessKindFromName,
  parseChapterListHtml,
  parseChapterQuizHtml,
} from '../src/cx.mjs';

const COURSE_HTML = `
<ul>
  <li class="course" courseId="1001" clazzId="2001" personId="3001">
    <div class="course-info">
      <span class="course-name">高等数学（上）</span>
      <a href="https://mooc1.chaoxing.com/mooc-ans/visit/stucoursemiddle?courseid=1001&clazzid=2001&cpi=3001">进入课程</a>
    </div>
  </li>
  <li class="course quit-course" courseId="1002" clazzId="2002" personId="3002">
    <span class="course-name">大学英语（二）</span>
    <a href="/mooc-ans/visit/stucoursemiddle?courseid=1002&clazzid=2002&cpi=3002">进入课程</a>
  </li>
</ul>`;

const WORK_LIST_HTML = `
<ul class="work-list">
  <li onclick="goTask(this);" data="https://mooc1.chaoxing.com/mooc-ans/mooc2/work/view?courseId=1001&classId=2001&workId=9001&answerId=77" aria-label="第三章 单元测验;未提交">
    <p class="overHidden2">第三章 单元测验</p>
    <span class="status">未提交</span>
    <div class="time">剩余 2天3小时</div>
  </li>
  <li onclick="goTask(this, 'x')" data="https://mooc1.chaoxing.com/mooc-ans/mooc2/work/view?courseId=1001&classId=2001&workId=9002" aria-label="实验报告;已完成">
    <p class="overHidden2">实验报告</p>
    <span class="status">已完成</span>
    <div class="time">已截止</div>
  </li>
</ul>`;

const TASK_HTML = `
<html><body>
  <form id="submitForm" action="/mooc-ans/work/submit?courseId=1001">
    <input type="hidden" name="courseId" value="1001">
    <div class="questionLi" data="5001" typename="单选题">
      <h3>1. 设 f(x)=x²，则 f′(2)=（ ）<span class="colorShallow">(单选题)</span></h3>
      <div class="answerBg" data="A"><span class="num_option" data="A">A</span><div class="answer_p">2</div></div>
      <div class="answerBg" data="B"><span class="num_option" data="B">B</span><div class="answer_p">4</div></div>
      <input type="hidden" id="answer5001" name="answer5001" value="">
    </div>
    <div class="questionLi" data="5002" typename="多选题">
      <h3>2. 下列哪些是偶数？</h3>
      <div class="answerBg" data="A"><span class="num_option" data="A">A</span><div class="answer_p">2</div></div>
      <div class="answerBg" data="B"><span class="num_option" data="B">B</span><div class="answer_p">3</div></div>
      <div class="answerBg" data="C"><span class="num_option" data="C">C</span><div class="answer_p">4</div></div>
      <input type="hidden" id="answer5002" name="answer5002" value="">
    </div>
    <div class="questionLi" data="5003" typename="填空题">
      <h3>3. 1 + 1 = ____</h3>
      <input type="hidden" name="tiankongsize5003" value="1">
      <textarea id="answerEditor50031" name="answerEditor50031"></textarea>
    </div>
    <div class="questionLi" data="5004" typename="简答题">
      <h3>4. 简述你自己的理解。</h3>
      <textarea id="answerEditor50041" name="answerEditor50041"></textarea>
    </div>
    <input type="hidden" id="questionIds" name="questionIds" value="">
  </form>
  <script>
    var _HOST_CP2_ = "https://mooc1.chaoxing.com";
    var courseId = "1001";
    var classId = "2001";
    var cpi = "3001";
    function clientType(){ return "1"; }
    function getformType(){ return "1"; }
  </script>
</body></html>`;

test('parseCourseCards extracts course ids and entry links', () => {
  const courses = parseCourseCards(COURSE_HTML, 'https://mooc1.chaoxing.com');
  assert.equal(courses.length, 2);
  assert.equal(courses[0].name, '高等数学（上）');
  assert.equal(courses[0].courseId, '1001');
  assert.equal(courses[0].classId, '2001');
  assert.match(courses[0].entryUrl, /stucoursemiddle/);
  assert.match(courses[1].entryUrl, /^https:\/\/mooc1\.chaoxing\.com\/mooc-ans\/visit\/stucoursemiddle/);
});

test('parseWorkListHtml reads work ids, status, deadline and completion', () => {
  const works = parseWorkListHtml(WORK_LIST_HTML, 'https://mooc1.chaoxing.com', { courseId: '1001', classId: '2001', cpi: '3001', name: '高等数学' });
  assert.equal(works.length, 2);
  const first = works[0];
  assert.equal(first.workId, '9001');
  assert.equal(first.name, '第三章 单元测验');
  assert.equal(first.status, '未提交');
  assert.equal(first.leftText, '2天3小时');
  assert.equal(first.completed, false);
  assert.equal(first.answerId, '77');
  const second = works[1];
  assert.equal(second.workId, '9002');
  assert.equal(second.completed, true);
  assert.equal(second.kind, 'attach');
  assert.equal(works.every((w) => w.source === 'real' && w.courseName === '高等数学'), true);
});

test('parseQuestionsFromHtml extracts options, blanks and subjective questions', () => {
  const questions = parseQuestionsFromHtml(TASK_HTML);
  assert.equal(questions.length, 4);
  assert.deepEqual(questions.map((q) => q.type), ['single', 'multi', 'blank', 'short']);
  assert.equal(questions[0].id, '5001');
  assert.equal(questions[0].stem, '设 f(x)=x²，则 f′(2)=（ ）');
  assert.deepEqual(questions[0].options, [{ key: 'A', text: '2' }, { key: 'B', text: '4' }]);
  assert.equal(questions[1].options.length, 3);
  assert.equal(questions[2].blankCount, 1);
  assert.equal(questions[3].stem, '简述你自己的理解。');
});

test('computeKind distinguishes quiz, subjective, mixed and unknown', () => {
  const questions = parseQuestionsFromHtml(TASK_HTML);
  assert.equal(computeKind(questions, ''), 'mixed');
  assert.equal(computeKind([questions[0], questions[1]], ''), 'quiz');
  assert.equal(computeKind([questions[3]], ''), 'subjective');
  assert.equal(computeKind([], ''), 'unknown');
});

test('guessKindFromName marks attachment-style names', () => {
  assert.equal(guessKindFromName('课程大作业（提交附件）'), 'attach');
  assert.equal(guessKindFromName('第三章 单元测验'), 'unknown');
});


test('parseChapterListHtml reads chapter ids, titles, and unfinished counts', () => {
  const html = `
    <div class="chapter_item" id="cur1" onclick="toOld('268068782', '1264729060', '158836286',0)" title="序言（一）">
      <div class="catalog_name"><span class="catalog_sbar">1.1</span> 序言（一）</div>
      <div class="catalog_task"><span class="catalog_points_yi">1</span></div>
    </div>
    <div class="chapter_item" id="cur2" onclick="toOld('268068782', '1264729171', '158836286',0)" title="序言（二）">
      <div class="catalog_name"><span class="catalog_sbar">1.2</span> 序言（二）</div>
    </div>`;
  const chapters = parseChapterListHtml(html);
  assert.equal(chapters.length, 2);
  assert.deepEqual(chapters[0], { courseId: '268068782', chapterId: '1264729060', classId: '158836286', section: '1.1', title: '1.1 序言（一）', unfin: 1 });
  assert.equal(chapters[1].unfin, 0);
  assert.equal(chapters[1].title, '1.2 序言（二）');
});

test('parseChapterQuizHtml decodes font-mapped stems and extracts single, multi, judge questions', () => {
  const html = `
    <div class="newTestTitle"><div class="fr testTit_status">待完成</div></div>
    <div class="ceyan_name"><h3>1.1 序言（一）</h3></div>
    <form id="form1">
      <div class="singleQuesId" data="9001">
        <div class="TiMu" data="0"></div>
        <div class="Zy_TItle"><i>1</i><span class="newZy_TItle">【单选题】</span><div class="font-cxsecret">敂擹擳于1923年</div></div>
        <ul class="Zy_ulTop">
          <li aria-label="A 选项甲选择"><span class="num_option" data="A">A</span><a class="after">选项甲</a></li>
          <li aria-label="B 选项乙选择"><span class="num_option" data="B">B</span><a class="after">选项乙</a></li>
        </ul>
      </div>
      <div class="singleQuesId" data="9002">
        <div class="TiMu" data="1"></div>
        <div class="Zy_TItle"><i>2</i><span class="newZy_TItle">【多选题】</span><div class="font-cxsecret">多选攇干</div></div>
        <ul class="Zy_ulTop">
          <li><span class="num_option_dx" data="A">A</span><a class="after">甲</a></li>
          <li><span class="num_option_dx" data="B">B</span><a class="after">乙</a></li>
          <li><span class="num_option_dx" data="C">C</span><a class="after">丙</a></li>
        </ul>
      </div>
      <div class="singleQuesId" data="9003">
        <div class="TiMu" data="3"></div>
        <div class="Zy_TItle"><i>3</i><div class="font-cxsecret">判断攇干</div></div>
        <ul class="Zy_ulTop">
          <li><span class="num_option" data="true">A</span><a class="after">对</a></li>
          <li><span class="num_option" data="false">B</span><a class="after">错</a></li>
        </ul>
      </div>
    </form>`;
  const parsed = parseChapterQuizHtml(html, { 敂: '蔡', 擹: '元', 擳: '培', 攇: '题' });
  assert.equal(parsed.title, '1.1 序言（一）');
  assert.equal(parsed.statusText, '待完成');
  assert.equal(parsed.questions.length, 3);
  assert.deepEqual(parsed.questions.map((q) => q.type), ['single', 'multi', 'judge']);
  assert.equal(parsed.questions[0].stem, '蔡元培于1923年');
  assert.deepEqual(parsed.questions[0].options.map((o) => o.key), ['A', 'B']);
  assert.equal(parsed.questions[1].stem, '多选题干');
  assert.deepEqual(parsed.questions[2].options, [{ key: 'true', text: '对' }, { key: 'false', text: '错' }]);
});

test('scanChapterQuizzes infers completed quiz when only another task is unfinished', async () => {
  const c = new ChaoxingClient({ cookies: [] });
  const chapter = { courseId: 'c1', classId: 'cl1', chapterId: 'ch1', title: 'ch1', unfin: 1 };
  c.getChapterList = async () => ({ params: { courseId: 'c1', classId: 'cl1', cpi: 'cp' }, chapters: [chapter] });
  const dash = 'x'.repeat(600);
  const makeCards = (videoPassed) => async (ch, params, num) => {
    if (num > 0) return { text: '' };
    const data = { defaults: { cpi: 'cp', ktoken: 'kt', fid: 'fid', userid: 'u1' }, attachments: [
      { type: 'video', jobid: 'v1', objectId: 'vobj', isPassed: videoPassed, property: { title: 'video' }, otherInfo: 'nodeId_ch1-cpi_cp' },
      { type: 'workid', jobid: 'work-q1', enc: 'enc1', property: { workid: 'q1', title: 'quiz ch1', worktype: 'workA', mid: 'm1' } },
    ] };
    return { text: `<html><body><!--${dash}--><script>mArg = ${JSON.stringify(data)};</script></body></html>` };
  };
  c.probeChapterQuizStatus = async () => ({ known: true, completed: true, status: '已完成', score: 90, retestRemaining: 2 });
  c.fetchChapterCards = makeCards(false);
  let res = await c.scanChapterQuizzes({ name: 'course' }, { limit: 1 });
  assert.equal(res.works.length, 1);
  assert.equal(res.works[0].completed, true);
  assert.equal(res.works[0].score, 90);
  c.fetchChapterCards = makeCards(true);
  res = await c.scanChapterQuizzes({ name: 'course' }, { limit: 1 });
  assert.equal(res.works.length, 1);
  assert.equal(res.works[0].completed, false);
  // A task without an explicit isPassed flag (for example a not-started video) still consumes the chapter's unfinished count.
  c.fetchChapterCards = makeCards(undefined);
  c.probeChapterQuizStatus = async () => ({ known: true, completed: true, status: '已完成' });
  res = await c.scanChapterQuizzes({ name: 'course' }, { limit: 1 });
  assert.equal(res.works.length, 1);
  assert.equal(res.works[0].completed, true);
  // A failed attempt below the pass mark is reported by the quiz page as a retake and must stay pending.
  c.probeChapterQuizStatus = async () => ({ known: true, completed: false, status: '待重做' });
  res = await c.scanChapterQuizzes({ name: 'course' }, { limit: 1 });
  assert.equal(res.works.length, 1);
  assert.equal(res.works[0].completed, false);
  assert.equal(res.works[0].status, '待重做');
  // A platform-completed quiz below the software's 80-point target stays in the unfinished list.
  c.fetchChapterCards = makeCards(false);
  c.probeChapterQuizStatus = async () => ({ known: true, completed: true, status: '已完成', score: 63.6, retestRemaining: 5 });
  res = await c.scanChapterQuizzes({ name: 'course' }, { limit: 1 });
  assert.equal(res.works.length, 1);
  assert.equal(res.works[0].completed, true);
  assert.equal(res.works[0].status, '已完成');
  assert.equal(res.works[0].belowTarget, true);
  assert.equal(res.works[0].score, 63.6);
  assert.equal(res.works[0].platformCompleted, true);
  // Once the highest score is fixed and no retakes remain, keep the low-score marker but do not make it runnable.
  c.probeChapterQuizStatus = async () => ({ known: true, completed: true, status: '已完成', score: 66.7, retestRemaining: 0 });
  res = await c.scanChapterQuizzes({ name: 'course' }, { limit: 1 });
  assert.equal(res.works[0].completed, true);
  assert.equal(res.works[0].belowTarget, true);
  assert.equal(res.works[0].status, '已完成');
  assert.equal(res.works[0].retestRemaining, 0);
});
