#!/usr/bin/env bash
# 作业助手 · 手机版 — 从仓库安装应用并安装破甲插件
set -euo pipefail

REPO_URL="${HM_REPO_URL:-https://github.com/zml-7/homework-mate.git}"
BRANCH="${HM_BRANCH:-main}"
TARGET="${HM_HOME:-$HOME/homework-mate}"
PROFILE="${DSH_PROFILE:-web}"
DRY_RUN=0
INSTALL_PLUGIN=1
START_APP=1

usage() {
  cat <<'USAGE'
用法：bash install.sh [选项]

选项：
  --profile NAME   要安装插件的 DSH profile（默认 $DSH_PROFILE，未设置时为 web）
  --dir PATH       从 GitHub 获取仓库时的目标目录（默认 $HM_HOME 或 ~/homework-mate）
  --no-plugin      只安装作业助手，不安装破甲插件
  --no-start       安装完成后不启动

本脚本会：
  1. 使用当前仓库；如果当前目录不是仓库，则从 GitHub 读取代码到 --dir。
  2. 安装作业助手的 Node 依赖。
  3. 从本仓库的 plugins/dsh-purge-community 生成插件包，并用 dsh plugin 安装到指定 profile。
  4. 启动本机作业助手服务。

运行前需要 Node.js 22+、npm 和 dsh。安装插件还需要当前 DSH profile 已初始化。
USAGE
}

while [ $# -gt 0 ]; do
  case "$1" in
    --profile) PROFILE="${2:?缺少 profile 名称}"; shift 2 ;;
    --dir) TARGET="${2:?缺少目录}"; shift 2 ;;
    --no-plugin) INSTALL_PLUGIN=0; shift ;;
    --no-start) START_APP=0; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "未知选项：$1" >&2; usage >&2; exit 2 ;;
  esac
done

script_dir=""
if [ -n "${BASH_SOURCE[0]:-}" ] && [ -f "${BASH_SOURCE[0]}" ]; then
  script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
fi

if [ -n "$script_dir" ] && [ -f "$script_dir/package.json" ] && [ -f "$script_dir/plugins/dsh-purge-community/package.json" ]; then
  APP_DIR="$script_dir"
  echo "使用仓库：$APP_DIR"
else
  APP_DIR="$TARGET"
  if [ -d "$APP_DIR/.git" ]; then
    echo "使用已有仓库：$APP_DIR"
  else
    if [ -e "$APP_DIR" ]; then
      echo "目标目录存在但不是 Git 仓库：$APP_DIR" >&2
      exit 1
    fi
    command -v git >/dev/null 2>&1 || { echo "需要 git 才能从 GitHub 读取仓库。" >&2; exit 1; }
    echo "从 GitHub 读取仓库：$REPO_URL"
    git clone --depth 1 --branch "$BRANCH" "$REPO_URL" "$APP_DIR"
  fi
fi

command -v node >/dev/null 2>&1 || { echo "需要 Node.js 22+。" >&2; exit 1; }
node -e 'const major=Number(process.versions.node.split(".")[0]); process.exit(major>=22?0:1)' || {
  echo "需要 Node.js 22+，当前：$(node --version)" >&2
  exit 1
}
command -v npm >/dev/null 2>&1 || { echo "需要 npm。" >&2; exit 1; }

cd "$APP_DIR"
if [ -d .git ] && [ -f scripts/check-privacy.mjs ]; then
  echo "[1/4] 安装前检查仓库隐私…"
  node scripts/check-privacy.mjs || { echo "仓库隐私检查未通过，停止安装。" >&2; exit 1; }
else
  echo "[1/4] 当前目录没有 .git，跳过 Git 跟踪文件隐私检查。"
fi
echo "[1/4] 安装作业助手依赖…"
if [ ! -d node_modules/cheerio ] || [ ! -d node_modules/playwright-core ]; then
  if [ "$DRY_RUN" = 1 ]; then
    echo "  [dry-run] npm ci --omit=dev --ignore-scripts"
  else
    npm ci --omit=dev --ignore-scripts --no-audit --no-fund
  fi
else
  echo "  依赖已存在，跳过。"
fi

if [ "$INSTALL_PLUGIN" = 1 ]; then
  echo "[2/4] 安装破甲插件到 DSH profile：$PROFILE"
  command -v dsh >/dev/null 2>&1 || { echo "找不到 dsh；请先安装并打开一次 DSH，或使用 --no-plugin 只安装应用。" >&2; exit 1; }
  PLUGIN_DIR="$APP_DIR/plugins/dsh-purge-community"
  [ -f "$PLUGIN_DIR/package.json" ] || { echo "仓库缺少破甲插件目录：$PLUGIN_DIR" >&2; exit 1; }
  PACK_TMP="$(mktemp -d)"
  trap 'rm -rf "$PACK_TMP"' EXIT
  PLUGIN_VERSION="$(node -p "require('./plugins/dsh-purge-community/package.json').version")"
  echo "  仓库内插件版本：$PLUGIN_VERSION"
  if [ "$DRY_RUN" = 1 ]; then
    echo "  [dry-run] npm pack --ignore-scripts --pack-destination $PACK_TMP $PLUGIN_DIR"
    echo "  [dry-run] dsh plugin --profile $PROFILE add <打包后的 tgz> --ignore-scripts"
  else
    npm pack --ignore-scripts --pack-destination "$PACK_TMP" "$PLUGIN_DIR" >/dev/null
    TGZ="$(find "$PACK_TMP" -maxdepth 1 -name 'dsh-purge-community-*.tgz' -print -quit)"
    [ -n "$TGZ" ] || { echo "插件打包失败，未找到 tgz。" >&2; exit 1; }
    dsh plugin --profile "$PROFILE" add "$TGZ" --ignore-scripts
    DSH_HOME_EFFECTIVE="${DSH_HOME:-$HOME/.dsh}"
    INSTALLED_PKG="$DSH_HOME_EFFECTIVE/profiles/$PROFILE/node_modules/dsh-purge-community/package.json"
    if [ -f "$INSTALLED_PKG" ]; then
      INSTALLED_VERSION="$(node -p "require(process.argv[1]).version" "$INSTALLED_PKG")"
      echo "  已安装：dsh-purge-community@$INSTALLED_VERSION"
    else
      echo "  已执行安装命令；未在默认 profile 目录找到版本文件，请用 DSH 插件页确认。" >&2
    fi
  fi
else
  echo "[2/4] 按 --no-plugin 跳过破甲插件。"
fi

echo "[3/4] 启动本机作业助手…"
if [ "$START_APP" = 1 ]; then
  if [ "$DRY_RUN" = 1 ]; then
    echo "  [dry-run] bash $APP_DIR/scripts/start.sh"
  else
    bash "$APP_DIR/scripts/start.sh"
  fi
else
  echo "  按 --no-start 跳过启动。"
fi

echo "[4/4] 完成。"
echo "  作业助手：http://127.0.0.1:8765/"
if [ "$INSTALL_PLUGIN" = 1 ]; then
  if [ "$DRY_RUN" = 1 ]; then
    echo "  [dry-run] 插件将写入 DSH profile：$PROFILE"
  else
    echo "  插件已写入 DSH profile：$PROFILE；请手动退出并重新打开 DSH，使插件生效。"
  fi
fi
echo "  视频自动播放还需要本机 Chromium（可用 HM_CHROME_PATH 指定）。"
