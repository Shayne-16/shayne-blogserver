#!/usr/bin/env bash
#
# 时寒blog · 服务器初始化（Ubuntu 22.04 / 24.04 LTS）
#
# 作用：安装 Nginx / certbot、创建发布目录、配置防火墙、写入站点配置并申请 HTTPS 证书。
# 只需在服务器上执行一次。之后的每次发布使用 scripts/deploy.sh。
#
# 用法（在服务器上）：
#   sudo bash deploy/setup-server.sh blog.example.com you@example.com
#
# 或者从本地通过部署脚本上传后执行：
#   npm run deploy:setup
#
set -euo pipefail

DOMAIN="${1:-}"
EMAIL="${2:-}"
APP_DIR="${APP_DIR:-/var/www/blog}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NGINX_TEMPLATE="$SCRIPT_DIR/nginx/blog.conf"

if [[ -z "$DOMAIN" ]]; then
  echo "用法: sudo bash $0 <域名> [邮箱]" >&2
  echo "例如: sudo bash $0 blog.example.com you@example.com" >&2
  exit 1
fi

if [[ "$EUID" -ne 0 ]]; then
  echo "请使用 sudo 运行此脚本。" >&2
  exit 1
fi

if [[ ! -f "$NGINX_TEMPLATE" ]]; then
  echo "找不到 Nginx 模板: $NGINX_TEMPLATE" >&2
  echo "请把整个 deploy/ 目录一起上传到服务器。" >&2
  exit 1
fi

OWNER="${SUDO_USER:-root}"
CERT_PATH="/etc/letsencrypt/live/$DOMAIN/fullchain.pem"

if [[ "$OWNER" == "root" ]]; then
  echo "⚠️  当前以 root 直接运行，网站目录将归 root 所有。"
  echo "    推荐以部署用户执行 sudo，或部署后手动 chown 到部署用户。"
fi

echo "==> 安装依赖"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y nginx certbot python3-certbot-nginx rsync curl ufw

echo "==> 创建目录"
mkdir -p "$APP_DIR/releases" /var/www/certbot
chown -R "$OWNER":www-data "$APP_DIR"
chmod -R 775 "$APP_DIR"

echo "==> 配置防火墙"
ufw allow OpenSSH >/dev/null 2>&1 || true
ufw allow 'Nginx Full' >/dev/null 2>&1 || true
ufw --force enable >/dev/null 2>&1 || true

echo "==> 写入初始 HTTP 配置"
cat > /etc/nginx/sites-available/lanyu.conf <<EOF
server {
    listen 80;
    listen [::]:80;
    server_name $DOMAIN;

    root $APP_DIR/current;
    index index.html;
    charset utf-8;

    location /.well-known/acme-challenge/ {
        root /var/www/certbot;
    }

    location / {
        try_files \$uri \$uri/ \$uri.html =404;
    }

    error_page 404 /404.html;
}
EOF

ln -sfn /etc/nginx/sites-available/lanyu.conf /etc/nginx/sites-enabled/lanyu.conf
rm -f /etc/nginx/sites-enabled/default

nginx -t
systemctl enable nginx >/dev/null 2>&1 || true
systemctl reload nginx

echo "==> 申请 HTTPS 证书"
HAVE_CERT=0
if [[ -n "$EMAIL" && "$EMAIL" != "you@example.com" ]]; then
  if certbot --nginx \
      -d "$DOMAIN" \
      --non-interactive \
      --agree-tos \
      --redirect \
      -m "$EMAIL"; then
    HAVE_CERT=1
  else
    echo "⚠️  证书申请失败。请确认域名已解析到本机，且安全组放行了 80/443。"
  fi
else
  echo "未提供有效邮箱，跳过自动签发。"
fi

if [[ -f "$CERT_PATH" ]]; then
  HAVE_CERT=1
fi

if [[ "$HAVE_CERT" -eq 1 ]]; then
  echo "==> 写入完整站点配置（HTTPS）"
  sed -e "s|__DOMAIN__|$DOMAIN|g" -e "s|__ROOT__|$APP_DIR|g" "$NGINX_TEMPLATE" \
    > /etc/nginx/sites-available/lanyu.conf
  nginx -t
  systemctl reload nginx
else
  echo "==> 暂时保留 HTTP 配置"
  echo "    证书就绪后重新执行本脚本，或手动用 deploy/nginx/blog.conf 替换站点配置。"
fi

echo
echo "✅ 服务器初始化完成"
echo "   域名:   https://$DOMAIN"
echo "   根目录: $APP_DIR"
echo "   下一步: 在本地运行 npm run deploy 上传站点"
