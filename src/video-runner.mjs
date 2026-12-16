import fs from 'node:fs';
import { chromium } from 'playwright-core';
import { AppError } from './util.mjs';

const DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function resolveChromiumExecutable() {
  const candidates = [
    process.env.HM_CHROME_PATH,
    '/tmp/chrome-hs/chrome-headless-shell-linux-arm64/chrome-headless-shell',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || null;
}

async function findVideoFrame(page, target, timeoutMs = 45_000) {
  const wantedId = String(target?.objectId || '').trim();
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    for (const frame of page.frames()) {
      const info = await frame.evaluate(() => {
        const v = document.querySelector('video');
        if (!v) return null;
        let frameObjectId = '';
        try { frameObjectId = String(window.frameElement?.getAttribute('objectid') || ''); } catch {}
        return { src: String(v.currentSrc || v.src || ''), frameObjectId };
      }).catch(() => null);
      if (!info) continue;
      if (!wantedId || info.src.includes(wantedId) || info.frameObjectId === wantedId) return frame;
    }
    await sleep(1500);
  }
  return null;
}

/**
 * Play a Chaoxing video in a desktop-mode headless browser.
 * The platform rejects mobile-browser playback ("手机浏览器无法记录"), so a desktop UA is required.
 */
export async function playVideoInDesktopBrowser({ video, cookies = [], onProgress = null, shouldStop = null }) {
  const executablePath = resolveChromiumExecutable();
  if (!executablePath) throw new AppError('本机没有可用于视频播放的 Chromium 浏览器', { code: 'VIDEO_BROWSER_MISSING', status: 500 });
  if (!video?.studyUrl) throw new AppError('视频缺少学习通章节地址', { code: 'VIDEO_URL_MISSING', status: 400 });
  const durationSec = Math.max(1, Number(video.durationSec) || 600);
  const maxMs = Math.max(180_000, durationSec * 2500 + 180_000);
  const start = Date.now();
  const browser = await chromium.launch({
    executablePath, headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'],
  });
  try {
    const context = await browser.newContext({ userAgent: DESKTOP_UA, viewport: { width: 1280, height: 900 }, locale: 'zh-CN' });
    await context.addCookies((cookies || []).map((c) => ({
      name: c.name, value: c.value,
      domain: c.domain && c.domain.includes('chaoxing') ? c.domain : '.chaoxing.com',
      path: c.path || '/', secure: true, httpOnly: Boolean(c.httpOnly),
    })));
    const page = await context.newPage();
    await page.goto(video.studyUrl, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForTimeout(6000);
    const bodyText = await page.evaluate(() => (document.body?.innerText || '').slice(0, 3000)).catch(() => '');
    if (/手机浏览器无法记录您的学习信息/.test(bodyText)) {
      throw new AppError('学习通仍按手机浏览器处理，页面不记录学习信息', { code: 'VIDEO_MOBILE_ONLY', status: 400 });
    }
    let frame = await findVideoFrame(page, video);
    if (!frame) throw new AppError('视频播放器没有加载出来', { code: 'VIDEO_PLAYER_MISSING', status: 502 });
    const initial = await frame.evaluate(() => {
      const v = document.querySelector('video');
      return v ? { duration: Number(v.duration) || 0, currentTime: Number(v.currentTime) || 0 } : null;
    }).catch(() => null);
    if (!initial) throw new AppError('章节里没有找到视频', { code: 'VIDEO_NOT_FOUND', status: 404 });
    await frame.evaluate(() => {
      const v = document.querySelector('video');
      if (!v) return;
      v.muted = true;
      v.play().catch(() => {});
    }).catch(() => {});
    let last = initial.currentTime;
    let lastReported = -1;
    let pausedTries = 0;
    let info = initial;
    while (true) {
      if (shouldStop?.()) throw new AppError('视频任务已停止', { code: 'VIDEO_STOPPED', status: 409 });
      await sleep(4000);
      info = await frame.evaluate(() => {
        const v = document.querySelector('video');
        return v ? { currentTime: Number(v.currentTime) || 0, duration: Number(v.duration) || 0, paused: Boolean(v.paused), ended: Boolean(v.ended) } : null;
      }).catch(() => null);
      if (!info) {
        const again = await findVideoFrame(page, video, 7000);
        if (again) { frame = again; continue; }
        throw new AppError('视频页面已关闭', { code: 'VIDEO_PAGE_CLOSED', status: 502 });
      }
      const reported = Math.floor(info.currentTime);
      if (reported !== lastReported) {
        lastReported = reported;
        try { onProgress?.({ progressSec: info.currentTime, durationSec: info.duration || durationSec }); } catch {}
      }
      if (info.duration > 0 && (info.ended || info.currentTime >= info.duration - 0.7)) break;
      if (info.paused) {
        pausedTries += 1;
        await frame.evaluate(() => {
          const v = document.querySelector('video');
          if (v) { v.muted = true; v.play().catch(() => {}); }
        }).catch(() => {});
        if (pausedTries > 30) throw new AppError('视频长时间被暂停，可能出现了弹题或验证', { code: 'VIDEO_STALLED', status: 409 });
      } else if (info.currentTime > last + 0.2) {
        pausedTries = 0;
      }
      last = info.currentTime;
      if (Date.now() - start > maxMs) throw new AppError('视频播放超时', { code: 'VIDEO_TIMEOUT', status: 504 });
    }
    // Give the player time to send its final progress heartbeat.
    await page.waitForTimeout(18_000);
    return { ok: true, currentTime: info.currentTime, duration: info.duration || durationSec };
  } finally {
    await browser.close().catch(() => {});
  }
}

export { DESKTOP_UA };
