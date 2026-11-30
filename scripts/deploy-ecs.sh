#!/usr/bin/env bash
#
# 更新线上静态站：本地构建 -> Workbench 上传 -> 服务器新 release -> 切换 current。
# 服务器信息只放在 .env.deploy.local（已被 .gitignore 忽略），不要提交。
#
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

ENV_FILE="${DEPLOY_ENV_FILE:-$ROOT_DIR/.env.deploy.local}"
if [[ -f "$ENV_FILE" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  set +a
fi

: "${INSTANCE_ID:?请先设置 INSTANCE_ID（放在 .env.deploy.local）}"
: "${SITE_URL:?请先设置 SITE_URL（例如 https://your-domain.com）}"
REGION="${REGION:-cn-hangzhou}"
REMOTE_ROOT="${REMOTE_ROOT:-/var/www/blog}"
STAMP="$(date +%Y%m%d-%H%M%S)"
LOCAL_TAR="/tmp/blog-dist.tar.gz"

cleanup() { rm -f "$LOCAL_TAR"; }
trap cleanup EXIT

echo "==> 构建（prebuild 会同步 blogs 仓库）"
SITE_URL="$SITE_URL" npm run build

echo "==> 打包"
tar -czf "$LOCAL_TAR" -C dist .

echo "==> 上传到 ECS"
workbench upload "$LOCAL_TAR" /tmp/ \
  -i "$INSTANCE_ID" -r "$REGION" -f

echo "==> 发布 release: $STAMP"
REMOTE_CMD="set -e
mkdir -p '$REMOTE_ROOT/releases/$STAMP'
tar -xzf /tmp/blog-dist.tar.gz -C '$REMOTE_ROOT/releases/$STAMP'
ln -sfn '$REMOTE_ROOT/releases/$STAMP' '$REMOTE_ROOT/current'
nginx -t
systemctl reload nginx
rm -f /tmp/blog-dist.tar.gz
echo released:$STAMP"

workbench exec -i "$INSTANCE_ID" -r "$REGION" -c "$REMOTE_CMD"

echo "==> 完成：$STAMP"
