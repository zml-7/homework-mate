#!/usr/bin/env bash
# 作业助手 · 手机版 — 停止本机服务
set -euo pipefail
cd "$(dirname "$0")/.."
DATA_DIR="${DATA_DIR:-$PWD/data}"
SERVER_JSON="${DATA_DIR}/server.json"
if [ ! -f "$SERVER_JSON" ]; then
  echo "没有找到运行记录：$SERVER_JSON"
  exit 0
fi
pid="$(node -e "const fs=require('fs');try{const d=JSON.parse(fs.readFileSync(process.argv[1],'utf8'));if(d.pid)process.stdout.write(String(d.pid))}catch{}" "$SERVER_JSON")"
if [ -z "$pid" ]; then
  echo "运行记录里没有有效 PID"
  exit 0
fi
if [ -r "/proc/$pid/cmdline" ] && grep -qa "server.mjs" "/proc/$pid/cmdline"; then
  kill "$pid"
  echo "已请求停止作业助手服务（PID $pid）"
else
  echo "PID $pid 不是作业助手服务，已跳过；运行记录可能已过期"
fi
