import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const SOURCE = fs.readFileSync(path.join(ROOT, 'public/userscripts/cx-video-stealth.user.js'), 'utf8');

test('userscript v3 metadata targets Chaoxing and requests the GM cross-origin bridge', () => {
  assert.match(SOURCE, /@name\s+课程视频进度助手/);
  assert.match(SOURCE, /@version\s+3\.0\.1/);
  assert.match(SOURCE, /@match\s+\*:\/\/\*\.chaoxing\.com\/\*/);
  assert.match(SOURCE, /@match\s+\*:\/\/\*\.chaoxing\.cn\/\*/);
  assert.match(SOURCE, /@run-at\s+document-start/);
  assert.match(SOURCE, /@grant\s+GM_xmlhttpRequest/);
  assert.match(SOURCE, /@connect\s+127\.0\.0\.1/);
  assert.match(SOURCE, /官方1x自动播放/);
});

test('userscript leaves the official player clock and playback rate untouched', () => {
  assert.doesNotMatch(SOURCE, /Object\.defineProperty\([^)]*(?:currentTime|playbackRate|ended)/);
  assert.doesNotMatch(SOURCE, /REAL_SPEED/);
  assert.doesNotMatch(SOURCE, /st\.virt/);
  assert.doesNotMatch(SOURCE, /attachShadow/);
  assert.doesNotMatch(SOURCE, /\.playbackRate\s*=/);
  assert.match(SOURCE, /if \(v\.paused && !v\.ended\)/);
  assert.match(SOURCE, /v\.play\(\)/);
});

test('userscript detects the real video-quiz DOM and auto answers through the local AI endpoint', () => {
  assert.match(SOURCE, /\.ans-videoquiz/);
  assert.match(SOURCE, /#videoquiz-submit/);
  assert.match(SOURCE, /#spanHas/);
  assert.match(SOURCE, /#spanNot/);
  assert.match(SOURCE, /aiOrient|找不到|继续学习/);
  assert.match(SOURCE, /findContinue/);
  assert.match(SOURCE, /AI_ENDPOINT:\s*'http:\/\/127\.0\.0\.1:8765\/api\/video\/answer'/);
  assert.match(SOURCE, /GM_xmlhttpRequest/);
  assert.match(SOURCE, /feedback: feedback \|\| \[\]/);
  assert.match(SOURCE, /choices/);
});

test('userscript detects question types, retries wrong answers, and auto continues playback', () => {
  assert.match(SOURCE, /多选题/);
  assert.match(SOURCE, /判断题/);
  assert.match(SOURCE, /单选题/);
  assert.match(SOURCE, /state\.tried\.push\(comboKey\)/);
  assert.match(SOURCE, /MAX_ROUNDS:\s*6/);
  assert.match(SOURCE, /MAX_TOTAL_ROUNDS:\s*24/);
  assert.match(SOURCE, /continueQuiz/);
  assert.match(SOURCE, /clickNext/);
  assert.match(SOURCE, /v\.ended === true/);
  assert.match(SOURCE, /autoNext|自动下一节|cxVideoAutoV3/);
  assert.match(SOURCE, /手动验证|人脸识别|拖动滑块/);
  assert.doesNotMatch(SOURCE, /\beval\s*\(/);
});
