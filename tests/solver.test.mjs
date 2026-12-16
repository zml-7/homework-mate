import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractJson,
  validateSolution,
  normalizeJudge,
  applyAccuracyTarget,
  buildMessages,
} from '../src/solver.mjs';

const q = (id, type, extra = {}) => ({
  id,
  type,
  typeName: extra.typeName || type,
  stem: extra.stem || `题目 ${id}`,
  options: extra.options || [],
  blankCount: extra.blankCount || 0,
});

test('extractJson handles fenced output and surrounding prose', () => {
  const parsed = extractJson('这是答案：\n```json\n{"answers":[{"id":"q1","answer":"B"}],"needsMaterial":false}\n```\n希望有帮助');
  assert.equal(parsed.answers[0].answer, 'B');
});

test('extractJson finds a balanced object even when braces appear in strings', () => {
  const parsed = extractJson('前缀 {"answers":[{"id":"q1","answer":"集合 {1,2} 的子集"}],"note":"a } b"} 后缀');
  assert.equal(parsed.answers[0].answer, '集合 {1,2} 的子集');
});

test('extractJson rejects content without an answers object', () => {
  assert.throws(() => extractJson('我不确定答案'), /不是可解析的 JSON/);
});

test('normalizeJudge handles Chinese and English truth values', () => {
  for (const v of ['对', '正确', '√', 'true', 'T', 'YES', '1']) assert.equal(normalizeJudge(v), '对');
  for (const v of ['错', '错误', '×', 'false', 'F', 'NO', '0']) assert.equal(normalizeJudge(v), '错');
  assert.equal(normalizeJudge('可能'), null);
});

test('validateSolution normalizes all question types', () => {
  const questions = [
    q('s1', 'single', { options: [{ key: 'A', text: '1' }, { key: 'B', text: '2' }] }),
    q('m1', 'multi', { options: [{ key: 'A', text: '1' }, { key: 'B', text: '2' }, { key: 'C', text: '3' }] }),
    q('j1', 'judge'),
    q('b1', 'blank', { blankCount: 2 }),
    q('t1', 'short'),
  ];
  const result = validateSolution({
    needsMaterial: false,
    answers: [
      { id: 's1', answer: 'b', explanation: 'ok', confidence: 0.9 },
      { id: 'm1', answer: 'c a c', explanation: 'ok' },
      { id: 'j1', answer: '√' },
      { id: 'b1', answer: ['2', '3'] },
      { id: 't1', answer: { text: '这是一段答案' } },
    ],
  }, questions);
  assert.equal(result.missing, 0);
  assert.equal(result.needsMaterial, false);
  assert.deepEqual(result.answers.map((a) => a.answer), ['B', 'AC', '对', ['2', '3'], '这是一段答案']);
  assert.equal(result.answers[0].confidence, 0.9);
});

test('validateSolution marks missing and mismatched options', () => {
  const questions = [
    q('s1', 'single', { options: [{ key: 'A', text: '1' }, { key: 'B', text: '2' }] }),
    q('s2', 'single', { options: [{ key: 'A', text: '1' }, { key: 'B', text: '2' }] }),
  ];
  const result = validateSolution({ answers: [{ id: 's1', answer: 'Z' }] }, questions);
  assert.equal(result.missing, 2);
  assert.equal(result.needsMaterial, true);
  assert.equal(result.answers[0].answer, null);
});

test('applyAccuracyTarget changes the expected share of objective questions only', () => {
  const answers = [
    { id: '1', type: 'single', answer: 'B', options: [{ key: 'A', text: '' }, { key: 'B', text: '' }] },
    { id: '2', type: 'multi', answer: 'BCD', options: ['A', 'B', 'C', 'D'].map((k) => ({ key: k, text: '' })) },
    { id: '3', type: 'judge', answer: '对' },
    { id: '4', type: 'blank', answer: ['3'], blankCount: 1 },
    { id: '5', type: 'single', answer: 'A', options: [{ key: 'A', text: '' }, { key: 'C', text: '' }] },
    { id: '6', type: 'short', answer: '主观题答案' },
  ];
  const high = applyAccuracyTarget(answers, 99, 'seed');
  assert.equal(high.changedCount, 0);
  const low = applyAccuracyTarget(answers, 60, 'seed');
  assert.equal(low.changedCount, 2);
  const changed = low.answers.filter((a) => a.changed);
  assert.equal(changed.length, 2);
  for (const a of changed) {
    assert.notEqual(a.type, 'short');
    assert.notDeepEqual(a.answer, a.originalAnswer);
  }
  assert.equal(low.answers.find((a) => a.type === 'short').answer, '主观题答案');
});

test('applyAccuracyTarget is deterministic for a given seed', () => {
  const answers = [1, 2, 3, 4, 5].map((i) => ({
    id: String(i), type: 'single', answer: 'A',
    options: [{ key: 'A', text: '' }, { key: 'B', text: '' }],
  }));
  const a = applyAccuracyTarget(answers, 60, 'fixed-seed');
  const b = applyAccuracyTarget(answers, 60, 'fixed-seed');
  assert.deepEqual(a.answers.map((x) => x.answer), b.answers.map((x) => x.answer));
  assert.equal(a.changedCount, 2);
});

test('buildMessages includes the exact questions and JSON contract', () => {
  const messages = buildMessages({
    courseName: '高等数学',
    name: '单元测验',
    typeLabel: '客观题',
    questions: [q('s1', 'single', { options: [{ key: 'A', text: '1' }, { key: 'B', text: '2' }] })],
  });
  assert.equal(messages.length, 2);
  assert.match(messages[0].content, /只输出一个合法的 JSON 对象/);
  assert.match(messages[1].content, /高等数学/);
  assert.match(messages[1].content, /"id": "s1"/);
});
