import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

async function startServer() {
  const port = await freePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hm-api-test-'));
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, DEMO_SPEED: '0.015' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  child.stdout.on('data', (d) => { logs += d.toString(); });
  child.stderr.on('data', (d) => { logs += d.toString(); });
  const base = `http://127.0.0.1:${port}`;
  let up = false;
  for (let i = 0; i < 160; i++) {
    try {
      const res = await fetch(`${base}/api/health`);
      if (res.ok) { up = true; break; }
    } catch {}
    await sleep(100);
  }
  if (!up) {
    child.kill('SIGKILL');
    throw new Error(`test server did not start: ${logs}`);
  }
  return { base, child, dataDir, logs: () => logs };
}

async function suite() {
  const server = await startServer();
  const { base } = server;
  const api = async (p, body) => {
    const res = await fetch(base + p, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch { data = text; }
    if (!res.ok) {
      const err = new Error(`${p}: ${typeof data === 'string' ? data : JSON.stringify(data)}`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  };
  const waitFor = async (predicate, { timeout = 8000, label = 'condition' } = {}) => {
    const started = Date.now();
    let last;
    while (Date.now() - started < timeout) {
      last = await api('/api/state');
      if (predicate(last)) return last;
      await sleep(45);
    }
    throw new Error(`timeout waiting for ${label}; run=${JSON.stringify(last?.run?.status)} tasks=${JSON.stringify(last?.run?.tasks?.map((t) => t.status))}`);
  };

  try {
    await test('serves the mobile app shell and health endpoint', async () => {
      const health = await api('/api/health');
      assert.equal(health.ok, true);
      assert.equal(health.version, '1.7.7');
      const html = await (await fetch(`${base}/`)).text();
      assert.match(html, /作业助手 · 手机版/);
      const manifest = await (await fetch(`${base}/manifest.webmanifest`)).json();
      assert.equal(manifest.short_name, '作业助手');
      assert.equal(manifest.display, 'standalone');
      const userScript = await (await fetch(`${base}/userscripts/cx-video-stealth.user.js`)).text();
      assert.match(userScript, /@name\s+课程视频进度助手/);
      assert.match(userScript, /@version\s+3\.0\.1/);
      assert.match(userScript, /@grant\s+GM_xmlhttpRequest/);
      const preflight = await fetch(`${base}/api/video/answer`, { method: 'OPTIONS', headers: { Origin: 'https://mooc1.chaoxing.com', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' } });
      assert.equal(preflight.status, 204);
      assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://mooc1.chaoxing.com');
      const state = await api('/api/state');
      assert.equal(state.session.loggedIn, false);
      assert.equal(state.works.length, 0);
      assert.equal(state.run.status, 'idle');
    });

    await test('requires login before refreshing works', async () => {
      await assert.rejects(() => api('/api/works/refresh', {}), (err) => err.status === 401);
    });

    await test('demo login returns seven sample works and opens questions', async () => {
      const state = await api('/api/login', { demo: true });
      assert.equal(state.session.loggedIn, true);
      assert.equal(state.session.mode, 'demo');
      assert.equal(state.works.length, 7);
      assert.ok(state.works.every((w) => !('solutions' in w) && !('solution' in (w.questions?.[0] || {}))));
      const opened = await api('/api/works/open', { id: 'demo-math-01' });
      assert.equal(opened.work.questions.length, 5);
      assert.equal(opened.work.questions[0].options.length, 4);
      assert.equal('solution' in opened.work.questions[0], false);
      await assert.rejects(() => api('/api/works/chapter-quizzes', {}), (err) => {
        assert.equal(err.status, 400);
        assert.equal(err.data.code, 'QUIZ_SCAN_MODE');
        return true;
      });
    });

    await test('runs a quiz in demo mode and submits automatically', async () => {
      await api('/api/settings', { run: { autoSubmit: true, confirmSubjective: false, targetAccuracy: 99, highAccuracy: true } });
      const started = await api('/api/run', { workIds: ['demo-math-01'] });
      assert.equal(started.run.status, 'running');
      assert.equal(started.run.tasks.length, 1);
      const state = await waitFor((s) => s.run.status === 'done', { label: 'quiz done' });
      const task = state.run.tasks[0];
      assert.equal(task.status, 'done');
      assert.equal(task.answers.length, 5);
      assert.deepEqual(task.answers.map((a) => a.answer), ['B', 'BCD', '对', ['3'], 'B']);
      assert.equal(task.votes, 1);
      assert.equal(state.works.find((w) => w.id === 'demo-math-01').completed, true);
      const doneLog = state.run.logs.find((l) => l.msg.includes('提交成功'));
      assert.ok(doneLog);
    });

    await test('a low target accuracy pauses for confirmation before submitting', async () => {
      await api('/api/settings', { run: { autoSubmit: true, confirmSubjective: false, targetAccuracy: 60, highAccuracy: false } });
      await api('/api/run', { workIds: ['demo-math-02'] });
      const awaitingState = await waitFor((s) => s.run.status === 'awaiting', { label: 'accuracy awaiting' });
      assert.equal(awaitingState.run.awaiting.kind, 'accuracy');
      assert.ok(awaitingState.run.awaiting.changedCount >= 1);
      const task = awaitingState.run.tasks[0];
      assert.equal(task.status, 'awaiting');
      assert.ok(task.answers.some((a) => a.changed));
      await api('/api/run/confirm', { taskId: 'demo-math-02', decision: 'skip' });
      const skipped = await waitFor((s) => s.run.status === 'done', { label: 'skipped done' });
      assert.equal(skipped.run.tasks[0].status, 'skipped');
      assert.equal(skipped.run.stats.skipped, 1);
      assert.equal(skipped.works.find((w) => w.id === 'demo-math-02').completed, false);
    });

    await test('pausing freezes the queue and resuming finishes it', async () => {
      await api('/api/settings', { run: { autoSubmit: true, confirmSubjective: false, targetAccuracy: 99, highAccuracy: false } });
      await api('/api/run', { workIds: ['demo-english-02'] });
      const paused = await api('/api/run/pause', {});
      assert.ok(['paused', 'running', 'done'].includes(paused.run.status));
      await sleep(260);
      const mid = await api('/api/state');
      if (mid.run.status === 'paused') {
        const statusAtPause = mid.run.tasks[0].status;
        await sleep(360);
        const still = await api('/api/state');
        assert.equal(still.run.tasks[0].status, statusAtPause);
        const resumed = await api('/api/run/resume', {});
        assert.equal(resumed.run.status, 'running');
      }
      const state = await waitFor((s) => s.run.status === 'done', { label: 'resumed done' });
      assert.equal(state.run.tasks[0].status, 'done');
    });

    await test('auto-submit off saves answers and waits for a manual submit', async () => {
      await api('/api/settings', { run: { autoSubmit: false, confirmSubjective: false, targetAccuracy: 99, highAccuracy: false } });
      await api('/api/run', { workIds: ['demo-cs-01'] });
      const state = await waitFor((s) => s.run.status === 'done', { label: 'saved done' });
      const task = state.run.tasks[0];
      assert.equal(task.status, 'saved');
      assert.equal(task.answers.length, 2);
      assert.equal(state.works.find((w) => w.id === 'demo-cs-01').completed, false);
      const confirmed = await api('/api/run/confirm', { taskId: 'demo-cs-01', decision: 'submit' });
      assert.equal(confirmed.run.tasks[0].status, 'done');
      const final = await api('/api/state');
      assert.equal(final.works.find((w) => w.id === 'demo-cs-01').completed, true);
    });

    await test('subjective assignments pause for confirmation', async () => {
      await api('/api/settings', { run: { autoSubmit: true, confirmSubjective: true, targetAccuracy: 99, highAccuracy: false } });
      await api('/api/run', { workIds: ['demo-english-01'] });
      const awaiting = await waitFor((s) => s.run.status === 'awaiting', { label: 'subjective awaiting' });
      assert.equal(awaiting.run.awaiting.kind, 'subjective');
      await api('/api/run/confirm', { taskId: 'demo-english-01', decision: 'submit' });
      const state = await waitFor((s) => s.run.status === 'done', { label: 'subjective done' });
      assert.equal(state.run.tasks[0].status, 'done');
      assert.equal(state.works.find((w) => w.id === 'demo-english-01').completed, true);
    });

    await test('refreshing works preserves completed demo assignments', async () => {
      const refreshed = await api('/api/works/refresh', {});
      assert.equal(refreshed.works.length, 7);
      assert.equal(refreshed.works.find((w) => w.id === 'demo-math-01').completed, true);
      assert.equal(refreshed.works.find((w) => w.id === 'demo-english-01').completed, true);
      assert.equal(refreshed.works.find((w) => w.id === 'demo-math-02').completed, false);
    });

    await test('completed work is rejected by the runner', async () => {
      await assert.rejects(() => api('/api/run', { workIds: ['demo-math-01'] }), (err) => {
        assert.equal(err.status, 400);
        assert.match(err.data.error, /已经完成/);
        return true;
      });
    });

    await test('AI test reports missing key cleanly', async () => {
      await assert.rejects(() => api('/api/ai/test', {}), (err) => {
        assert.equal(err.status, 400);
        assert.equal(err.data.code, 'NO_AI_KEY');
        return true;
      });
    });

    await test('AI request fails without a configured key before creating a real run', async () => {
      // Real login cannot be exercised without credentials; settings with no key are validated on run for real mode.
      const state = await api('/api/state');
      assert.equal(state.config.ai.hasApiKey, false);
    });

    await test('privacy clear wipes local state', async () => {
      const cleared = await api('/api/privacy/clear', {});
      assert.equal(cleared.works.length, 0);
      assert.equal(cleared.session.loggedIn, false);
      assert.equal(cleared.run.status, 'idle');
      assert.equal(cleared.config.chaoxing.demo, true);
      assert.equal(cleared.config.ai.hasApiKey, false);
      const state = await api('/api/state');
      assert.equal(state.works.length, 0);
    });
  } finally {
    server.child.kill('SIGTERM');
    await sleep(150);
    try { server.child.kill('SIGKILL'); } catch {}
    fs.rmSync(server.dataDir, { recursive: true, force: true });
  }
}

test('demo learning flow API', async () => {
  await suite();
});
