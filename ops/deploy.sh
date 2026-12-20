#!/usr/bin/env bash
# =============================================================================
# 部署《洗地毯 · Rug Wash》到 https://sanfine.art/weegames/
#
# 独立静态小站，与艺术站（sanfine.art Astro 站点）解耦：
#   - 上传 dist/ → 源站 /opt/weegames/
#   - nginx 片段 → 源站 /etc/nginx/locations.d/weegames.conf
#   - nginx -t + 平滑 reload；不碰 /opt/sanfine，不重启 Node
#
# 用法：
#   npm run build
#   bash ops/deploy.sh --dry-run   # 只做本地预检
#   bash ops/deploy.sh             # 上传 + 校验 + 线上自检
# =============================================================================
set -euo pipefail
cd "$(dirname "$0")/.."

REMOTE_HOST="${REMOTE_HOST:-sanfine-prod-cf}"
REMOTE_DIR="/opt/weegames"
SNIPPET_DIR="/etc/nginx/locations.d"
SNIPPET="$SNIPPET_DIR/weegames.conf"
ART_CONF="/etc/nginx/sites-available/sanfine"
PUBLIC_URL="https://sanfine.art/weegames/"
DRY_RUN=0
[ "${1:-}" = "--dry-run" ] && DRY_RUN=1

say() { printf '%s\n' "$*"; }
die() { printf '❌ %s\n' "$*" >&2; exit 1; }

say "==> [0/6] 本地预检"
[ -f dist/index.html ] || die "缺 dist/index.html —— 先跑 npm run build"
[ -f ops/weegames.conf ] || die "缺 ops/weegames.conf"
LOCAL_SHA=$(shasum -a 256 dist/index.html | awk '{print $1}')
say "    dist/index.html sha256 = $LOCAL_SHA"
say "    $(du -sh dist | awk '{print $1}') dist/"
say "    目标: $REMOTE_HOST:$REMOTE_DIR  →  $PUBLIC_URL"

if [ "$DRY_RUN" = "1" ]; then
  say "    (dry-run) 不连接源站。移除 --dry-run 即上传并重载 nginx。"
  exit 0
fi

say ""
say "==> [1/6] 检查艺术站 nginx 挂载点"
ssh -o BatchMode=yes -o ConnectTimeout=20 "$REMOTE_HOST" \
  "grep -qF 'include $SNIPPET_DIR/*.conf;' $ART_CONF && echo MOUNT_OK" \
  || die "艺术站 nginx 的 $ART_CONF 里没有 include $SNIPPET_DIR/*.conf;"

say ""
say "==> [2/6] 打包 dist/ 并上传到源站"
TMP_TGZ="$(mktemp -t weegames-deploy).tar.gz"
trap 'rm -f "$TMP_TGZ"' EXIT
COPYFILE_DISABLE=1 tar -C dist -czf "$TMP_TGZ" .
scp -q "$TMP_TGZ" "$REMOTE_HOST:/tmp/weegames-deploy.tar.gz"
ssh -o BatchMode=yes "$REMOTE_HOST" \
  "mkdir -p $REMOTE_DIR && find $REMOTE_DIR -mindepth 1 -maxdepth 1 -exec rm -rf {} + && tar -xzf /tmp/weegames-deploy.tar.gz -C $REMOTE_DIR && rm -f /tmp/weegames-deploy.tar.gz && chmod -R a+rX $REMOTE_DIR && echo UPLOAD_OK"

say ""
say "==> [3/6] 上传 nginx 片段（先备份旧片段）"
ssh -o BatchMode=yes "$REMOTE_HOST" \
  "mkdir -p $SNIPPET_DIR && { [ -f $SNIPPET ] && cp -f $SNIPPET $SNIPPET.bak || true; }"
scp -q ops/weegames.conf "$REMOTE_HOST:$SNIPPET"

say ""
say "==> [4/6] nginx -t 校验 + 平滑重载"
ssh -o BatchMode=yes "$REMOTE_HOST" \
  "nginx -t || { [ -f $SNIPPET.bak ] && cp -f $SNIPPET.bak $SNIPPET || rm -f $SNIPPET; echo 'nginx -t 失败，已还原旧片段'; exit 1; }; systemctl reload nginx && systemctl is-active nginx"

say ""
say "==> [5/6] 线上自检（HTTP + 三方 sha256）"
REMOTE_SHA=$(ssh -o BatchMode=yes "$REMOTE_HOST" "sha256sum $REMOTE_DIR/index.html" | awk '{print $1}')
CODE=$(curl -s -m 25 -o /tmp/weegames_live.html -w '%{http_code}' "$PUBLIC_URL" || echo 000)
if [ "$CODE" != "200" ]; then
  say "    本机取不到 $PUBLIC_URL（可能规则无法直连）；改从源站自取"
  CODE=$(ssh -o BatchMode=yes "$REMOTE_HOST" "curl -s -m 25 -o /tmp/weegames_live.html -w '%{http_code}' $PUBLIC_URL" || echo 000)
  ssh -o BatchMode=yes "$REMOTE_HOST" "cat /tmp/weegames_live.html" > /tmp/weegames_live.html || true
fi
LIVE_SHA=$(shasum -a 256 /tmp/weegames_live.html | awk '{print $1}')
say "    HTTP $CODE"
say "    本地 sha256 = $LOCAL_SHA"
say "    源站 sha256 = $REMOTE_SHA"
say "    线上 sha256 = $LIVE_SHA"
if [ "$CODE" = "200" ] && [ "$REMOTE_SHA" = "$LOCAL_SHA" ] && [ "$LIVE_SHA" = "$LOCAL_SHA" ]; then
  say "    ✅ 三方一致，上线成功"
else
  die "自检未通过（HTTP $CODE 或 sha256 不一致）"
fi

say ""
say "已发布：$PUBLIC_URL"
