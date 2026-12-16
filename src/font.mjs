import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import { ROOT } from './config.mjs';
import { AppError } from './util.mjs';

const HELPER = path.join(ROOT, 'scripts', 'decode_font.py');
const cache = new Map();

function extractStyle(html) {
  const m = String(html || '').match(/<style[^>]*id=["']cxSecretStyle["'][^>]*>([\s\S]*?)<\/style>/i);
  return m ? m[1] : '';
}

/**
 * Returns a per-page mapping {obfuscatedChar: realChar} for pages that carry
 * Chaoxing's custom "cxSecretStyle" font. Pages without the font return {}.
 */
export function decodeFontMap(html) {
  const style = extractStyle(html);
  if (!style) return {};
  const key = crypto.createHash('sha1').update(style).digest('hex');
  if (cache.has(key)) return cache.get(key);

  let result;
  try {
    result = spawnSync('python3', [HELPER], {
      input: String(html || ''),
      encoding: 'utf8',
      timeout: 30_000,
      maxBuffer: 24 * 1024 * 1024,
    });
  } catch (err) {
    throw new AppError('章节测验字体解码器启动失败', {
      code: 'FONT_DECODER',
      status: 500,
      hint: '请确认本机 python3 可用；首次使用需要执行 pip install fonttools。',
    });
  }
  if (result.error || result.status !== 0) {
    throw new AppError('章节测验字体解码器执行失败', {
      code: 'FONT_DECODER',
      status: 500,
      hint: `请确认已安装 fonttools（pip install fonttools）。${result.error ? result.error.message : String(result.stderr || '').slice(0, 120)}`,
    });
  }
  let data;
  try {
    data = JSON.parse(String(result.stdout || '').trim().split('\n').pop() || '{}');
  } catch {
    data = {};
  }
  if (!data.ok) {
    throw new AppError('章节测验字体解码失败', {
      code: 'FONT_DECODER',
      status: 500,
      hint: `${data.error || '未知原因'}。请确认已安装 fonttools（pip install fonttools）。`,
    });
  }
  const map = data.map && typeof data.map === 'object' ? data.map : {};
  cache.set(key, map);
  return map;
}

export function applyFontMap(text, map) {
  const raw = String(text ?? '');
  if (!map || !Object.keys(map).length) return raw;
  let out = '';
  for (const ch of raw) out += map[ch] || ch;
  return out;
}
