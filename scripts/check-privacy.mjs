#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
let files = [];
try {
  files = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
} catch {
  console.error('需要在 Git 仓库里运行隐私检查。');
  process.exit(2);
}
const badPaths = files.filter((f) => /(^|\/)(data|node_modules)\//.test(f) || /(^|\/)(secrets|session)\.json$/.test(f) || /(^|\/)\.env(\.|$)/.test(f) || f.endsWith('.log'));
const keyPatterns = [
  { name: 'OpenAI/DeepSeek 风格 API Key', re: /sk-[A-Za-z0-9_-]{20,}/ },
  { name: '私钥', re: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { name: 'GitHub Token', re: /gh[pousr]_[A-Za-z0-9]{30,}/ },
];
const findings = [];
for (const f of files) {
  if (!/\.(md|txt|js|mjs|json|html|css|sh|py|yml|yaml|env)$/i.test(f)) continue;
  let text;
  try { text = fs.readFileSync(path.join(root, f), 'utf8'); } catch { continue; }
  for (const p of keyPatterns) if (p.re.test(text)) findings.push(`${f}: ${p.name}`);
}
if (!badPaths.length && !findings.length) {
  console.log(`隐私检查通过：${files.length} 个已跟踪文件未发现敏感路径或密钥模式。`);
  process.exit(0);
}
if (badPaths.length) console.error('发现不应跟踪的敏感路径：\n' + badPaths.join('\n'));
if (findings.length) console.error('发现疑似密钥：\n' + findings.join('\n'));
process.exit(1);
