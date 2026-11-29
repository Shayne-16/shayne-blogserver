#!/usr/bin/env bash
#
# 时寒blog · 一键部署
#
# 本地构建 → rsync 到 releases/<时间戳> → 原子切换 current 软链接 → 健康检查
#
# 使用：
#   cp .env.deploy.example .env.deploy   # 填写服务器信息
#   npm run deploy:setup                 # 首次：初始化服务器 + 申请 HTTPS
#   npm run deploy                       # 日常发布
#   npm run deploy:rollback              # 回滚到上一个版本
#
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

ENV_FILE="${DEPLOY_ENV_FILE:-$ROOT_DIR/.env.deploy}"
if [[ -f "$ENV_FILE" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  set +a
fi

DEPLOY_HOST="${DEPLOY_HOST:-}"
DEPLOY_USER="${DEPLOY_USER:-deploy}"
SSH_PORT="${SSH_PORT:-22}"
APP_DIR="${APP_DIR:-/var/www/blog}"
KEEP_RELEASES="${KEEP_RELEASES:-5}"
SITE_URL="${SITE_URL:-}"
DEPLOY_DOMAIN="${DEPLOY_DOMAIN:-}"
CERTBOT_EMAIL="${CERTBOT_EMAIL:-}"

# 没写 SITE_URL 时，用域名兜底，避免 canonical / RSS 变成 example.com
if [[ -z "$SITE_URL" && -n "$DEPLOY_DOMAIN" ]]; then
  SITE_URL="https://$DEPLOY_DOMAIN"
fi

if ! [[ "$KEEP_RELEASES" =~ ^[0-9]+$ ]] || [[ "$KEEP_RELEASES" -lt 1 ]]; then
  KEEP_RELEASES=5
fi

if [[ -z "$DEPLOY_HOST" ]]; then
  echo "缺少 DEPLOY_HOST。请先执行：" >&2
  echo "  cp .env.deploy.example .env.deploy" >&2
  echo "  然后填写服务器地址与域名。" >&2
  exit 1
fi

REMOTE="${DEPLOY_USER}@${DEPLOY_HOST}"
SSH_OPTS=(-p "$SSH_PORT" -o ConnectTimeout=15 -o ServerAliveInterval=15)
RSYNC_SSH="ssh -p $SSH_PORT -o ConnectTimeout=15"

run_remote() {
  ssh "${SSH_OPTS[@]}" "$REMOTE" "$@"
}

# ---------------------------------------------------------------- rollback
if [[ "${1:-}" == "--rollback" ]]; then
  echo "==> 回滚 $REMOTE:$APP_DIR"
  ssh "${SSH_OPTS[@]}" "$REMOTE" bash -s <<EOF
set -euo pipefail
CURRENT="\$(readlink -f "$APP_DIR/current")"
PREV="\$(ls -1dt "$APP_DIR"/releases/*/ 2>/dev/null | sed 's:/*\$::' | grep -v "^\$CURRENT\$" | head -n 1 || true)"
if [[ -z "\$PREV" ]]; then
  echo "没有可回滚的历史版本。" >&2
  exit 1
fi
ln -sfn "\$PREV" "$APP_DIR/current"
echo "已回滚到: \$PREV"
EOF
  exit 0
fi

# ------------------------------------------------------------------ setup
if [[ "${1:-}" == "--setup" ]]; then
  if [[ -z "$DEPLOY_DOMAIN" ]]; then
    echo "缺少 DEPLOY_DOMAIN，无法初始化服务器。" >&2
    exit 1
  fi

  echo "==> 上传部署配置到 $REMOTE:/tmp/lanyu-deploy"
  rsync -az --delete -e "$RSYNC_SSH" deploy/ "$REMOTE:/tmp/lanyu-deploy/"

  echo "==> 初始化服务器（可能需要输入 sudo 密码）"
  ssh -t "${SSH_OPTS[@]}" "$REMOTE" \
    "sudo env APP_DIR='$APP_DIR' bash /tmp/lanyu-deploy/setup-server.sh '$DEPLOY_DOMAIN' '$CERTBOT_EMAIL'"
fi

# ------------------------------------------------------------------ build
echo "==> 构建静态站点"
if [[ -n "$SITE_URL" ]]; then
  SITE_URL="$SITE_URL" npm run build
else
  npm run build
fi

if [[ ! -f dist/index.html ]]; then
  echo "构建失败：dist/index.html 不存在。" >&2
  exit 1
fi

# ----------------------------------------------------------------- upload
STAMP="$(date +%Y%m%d-%H%M%S)"
RELEASE="$APP_DIR/releases/$STAMP"

echo "==> 上传到 $REMOTE:$RELEASE"
run_remote "mkdir -p '$RELEASE'"
rsync -az --delete --chmod=D755,F644 -e "$RSYNC_SSH" dist/ "$REMOTE:$RELEASE/"

# ---------------------------------------------------------------- activate
echo "==> 切换 current 软链接"
run_remote "ln -sfn '$RELEASE' '$APP_DIR/current' && ls -1dt '$APP_DIR'/releases/*/ | tail -n +$((KEEP_RELEASES + 1)) | xargs -r rm -rf"

# ---------------------------------------------------------------- verify
if [[ -n "$SITE_URL" ]]; then
  echo "==> 健康检查 $SITE_URL"
  HTTP_CODE="000"
  for _ in 1 2 3; do
    HTTP_CODE="$(curl -sL -o /dev/null -w '%{http_code}' --max-time 15 "${SITE_URL%/}/?deploy=$STAMP" || true)"
    if [[ "$HTTP_CODE" == "200" ]]; then break; fi
    sleep 1
  done

  if [[ "$HTTP_CODE" != "200" ]]; then
    echo "⚠️  首页返回 $HTTP_CODE。可使用 npm run deploy:rollback 回滚。" >&2
    exit 1
  fi

  INDEX_CODE="$(curl -sL -o /dev/null -w '%{http_code}' --max-time 15 "${SITE_URL%/}/search-index.json" || true)"
  echo "    首页 $HTTP_CODE · 搜索索引 $INDEX_CODE"
fi

echo
echo "✅ 部署完成：${SITE_URL:-$DEPLOY_DOMAIN}（版本 $STAMP）"
