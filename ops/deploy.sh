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
#   bash ops/deploy.sh --help      # 参数说明
# =============================================================================
set -euo pipefail
cd "$(dirname "$0")/.."

REMOTE_HOST="${REMOTE_HOST:-sanfine-prod-cf}"
REMOTE_DIR="/opt/weegames"
STAGE_DIR="/opt/weegames.stage"   # 解压暂存目录，解压成功后才切换
OLD_DIR="/opt/weegames.old"       # 上一版备份，切换失败时回滚
SNIPPET_DIR="/etc/nginx/locations.d"
SNIPPET="$SNIPPET_DIR/weegames.conf"
ART_CONF="/etc/nginx/sites-available/sanfine"
PUBLIC_URL="https://sanfine.art/weegames/"
DRY_RUN=0

usage() {
  cat <<'EOF'
用法：bash ops/deploy.sh [选项]

选项：
  --dry-run   只做本地预检，不连接源站、不做任何改动
  -h, --help  显示本帮助

环境变量：
  REMOTE_HOST  SSH 主机别名（默认 sanfine-prod-cf）

未识别的参数会直接报错退出，避免拼错参数时误触发线上部署。
EOF
}

for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    -h | --help)
      usage
      exit 0
      ;;
    *)
      printf '❌ 未识别的参数：%s\n\n' "$arg" >&2
      usage >&2
      exit 2
      ;;
  esac
done

say() { printf '%s\n' "$*"; }
die() { printf '❌ %s\n' "$*" >&2; exit 1; }

# macOS 用 shasum，Linux 用 sha256sum
sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
  else
    shasum -a 256 "$1" | awk '{print $1}'
  fi
}

say "==> [0/6] 本地预检"
[ -f dist/index.html ] || die "缺 dist/index.html —— 先跑 npm run build"
[ -f ops/weegames.conf ] || die "缺 ops/weegames.conf"
LOCAL_SHA=$(sha256_of dist/index.html)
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
say "==> [2/6] 打包 dist/ 并上传到源站（解压到暂存目录，不动线上目录）"
TMP_DIR="$(mktemp -d -t weegames-deploy)"
TMP_TGZ="$TMP_DIR/weegames-deploy.tar.gz"
trap 'rm -rf "$TMP_DIR"' EXIT
COPYFILE_DISABLE=1 tar -C dist -czf "$TMP_TGZ" .
scp -q "$TMP_TGZ" "$REMOTE_HOST:/tmp/weegames-deploy.tar.gz"
# 先解到暂存目录并校验 index.html 存在；失败时线上目录完全不受影响
ssh -o BatchMode=yes "$REMOTE_HOST" \
  "set -e; rm -rf $STAGE_DIR; mkdir -p $STAGE_DIR; tar -xzf /tmp/weegames-deploy.tar.gz -C $STAGE_DIR; rm -f /tmp/weegames-deploy.tar.gz; chmod -R a+rX $STAGE_DIR; test -f $STAGE_DIR/index.html; echo STAGE_OK"

say ""
say "==> [3/6] 切换内容（先备份旧版，失败自动回滚）"
# 旧版先改名留存，新版改名到位后才删除旧版；切换失败则把旧版改回原位
ssh -o BatchMode=yes "$REMOTE_HOST" \
  "set -e; rm -rf $OLD_DIR; if [ -d $REMOTE_DIR ]; then mv $REMOTE_DIR $OLD_DIR; fi; if mv $STAGE_DIR $REMOTE_DIR; then rm -rf $OLD_DIR; echo SWAP_OK; else if [ -d $OLD_DIR ]; then mv $OLD_DIR $REMOTE_DIR; fi; exit 1; fi"

say ""
say "==> [4/6] 上传 nginx 片段并校验（先备份旧片段）"
ssh -o BatchMode=yes "$REMOTE_HOST" \
  "mkdir -p $SNIPPET_DIR && { [ -f $SNIPPET ] && cp -f $SNIPPET $SNIPPET.bak || true; }"
scp -q ops/weegames.conf "$REMOTE_HOST:$SNIPPET"

say ""
say "==> [5/6] nginx -t 校验 + 平滑重载"
ssh -o BatchMode=yes "$REMOTE_HOST" \
  "nginx -t || { [ -f $SNIPPET.bak ] && cp -f $SNIPPET.bak $SNIPPET || rm -f $SNIPPET; echo 'nginx -t 失败，已还原旧片段'; exit 1; }; systemctl reload nginx && systemctl is-active nginx"

say ""
say "==> [6/6] 线上自检（HTTP + 三方 sha256）"
REMOTE_SHA=$(ssh -o BatchMode=yes "$REMOTE_HOST" "sha256sum $REMOTE_DIR/index.html" | awk '{print $1}')
LIVE_HTML="$TMP_DIR/weegames_live.html"
# 注意：curl 失败时 -w 自己就会输出 000，不能再 || echo 000（会变成 000000）
CODE=$(curl -s -m 25 -o "$LIVE_HTML" -w '%{http_code}' "$PUBLIC_URL" || true)
[ -n "$CODE" ] || CODE=000
if [ "$CODE" != "200" ]; then
  say "    本机取不到 $PUBLIC_URL（可能规则无法直连）；改从源站自取"
  CODE=$(ssh -o BatchMode=yes "$REMOTE_HOST" "curl -s -m 25 -o /tmp/weegames_live.html -w '%{http_code}' $PUBLIC_URL" || true)
  [ -n "$CODE" ] || CODE=000
  ssh -o BatchMode=yes "$REMOTE_HOST" "cat /tmp/weegames_live.html" > "$LIVE_HTML" || true
fi
LIVE_SHA=$(sha256_of "$LIVE_HTML")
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
