#!/usr/bin/env bash
# 作业助手 · 手机版 — 一键启动本机服务
set -euo pipefail
cd "$(dirname "$0")/.."

PORT="${PORT:-8765}"
HOST="${HOST:-127.0.0.1}"
DATA_DIR="${DATA_DIR:-$PWD/data}"
export PORT HOST DATA_DIR
mkdir -p "$DATA_DIR"

health_url="http://127.0.0.1:${PORT}/api/health"
check_health() {
  node -e "fetch(process.argv[1],{signal:AbortSignal.timeout(1500)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" "$health_url" >/dev/null 2>&1
}

if check_health; then
  echo "作业助手已在运行：http://127.0.0.1:${PORT}/"
  exit 0
fi

if [ ! -d node_modules/cheerio ]; then
  echo "首次运行，正在安装依赖…"
  npm install --no-audit --no-fund
fi
if command -v python3 >/dev/null 2>&1 && ! python3 -c "import fontTools" >/dev/null 2>&1; then
  echo "正在安装章节测验题干解码依赖 fonttools…"
  python3 -m pip install fonttools --quiet >/dev/null 2>&1 || true
fi

nohup node server.mjs >> "$DATA_DIR/server.log" 2>&1 &
pid=$!

for _ in $(seq 1 40); do
  if check_health; then
    echo "作业助手已启动：http://127.0.0.1:${PORT}/"
    echo "进程 PID：${pid}"
    echo "数据目录：${DATA_DIR}"
    exit 0
  fi
  sleep 0.25
done

echo "启动失败，最近日志："
tail -n 20 "$DATA_DIR/server.log" 2>/dev/null || true
exit 1
