#!/usr/bin/env bash
# BARFF konkurs — cPanel serverida Cron (har 5 daqiqa) ishga tushiradi. docs/DEPLOY.md
#   bash ~/konkurs-deploy/server-pull.sh            # cron
#   bash ~/konkurs-deploy/server-pull.sh --force    # qayta o'rnatish
#   bash ~/konkurs-deploy/server-pull.sh --status   # holat
# Sozlamalar (ixtiyoriy) ~/.konkurs-deploy/config: REPO_DIR, APP_DIR, DEPLOY_URL
main() {
  set -uo pipefail
  umask 022
  export PATH="$PATH:/usr/local/bin:/usr/local/cpanel/3rdparty/bin"
  local STATE="$HOME/.konkurs-deploy"
  mkdir -p "$STATE"
  [[ -f "$STATE/config" ]] && { set -a; . "$STATE/config"; set +a; }
  abs() { [[ "$1" = /* ]] && echo "$1" || echo "$HOME/$1"; }
  local REPO_DIR APP_DIR DEPLOY_URL LOG
  REPO_DIR="$(abs "${REPO_DIR:-konkurs-deploy}")"
  APP_DIR="$(abs "${APP_DIR:-barff-konkurs}")"
  DEPLOY_URL="${DEPLOY_URL:-}"
  LOG="$HOME/konkurs-deploy.log"
  log() { echo "$(TZ=Asia/Tashkent date '+%F %T') $*" >> "$LOG"; [[ -t 1 ]] && echo "$*"; return 0; }

  local FORCE=0
  case "${1:-}" in
    --force | —force | –force | force) FORCE=1 ;;
    --status | —status | –status | status)
      echo "Joriy: $(cat "$STATE/current" 2>/dev/null || echo —)"; echo "Xato: $(cat "$STATE/failed" 2>/dev/null || echo —)"
      tail -n 15 "$LOG" 2>/dev/null; return 0 ;;
    '') ;;
    *) echo "Noma'lum parametr: $1" >&2; return 2 ;;
  esac

  mkdir "$STATE/lock" 2>/dev/null || {
    if (($(date +%s) - $(stat -c %Y "$STATE/lock" 2>/dev/null || echo 0) > 1800)); then rm -rf "$STATE/lock"; mkdir "$STATE/lock" || return 0; else return 0; fi
  }
  trap "rm -rf '$STATE/lock'" EXIT

  [[ -d "$REPO_DIR/.git" ]] || { log "✗ $REPO_DIR git klon emas (docs/DEPLOY.md)"; return 1; }
  cd "$REPO_DIR" || return 1
  git fetch --quiet --depth=1 origin deploy 2>>"$LOG" || { log "✗ git fetch xato"; return 1; }
  local remote; remote="$(git rev-parse FETCH_HEAD)"
  if ((!FORCE)); then
    [[ "$remote" == "$(cat "$STATE/current" 2>/dev/null)" ]] && return 0
    [[ "$remote" == "$(cat "$STATE/failed" 2>/dev/null)" ]] && return 0
  fi
  git reset --quiet --hard FETCH_HEAD || { log "✗ git reset xato"; return 1; }
  [[ -f app/app.cjs && -f app/server.mjs ]] || { log "✗ build to'liq emas"; echo "$remote" > "$STATE/failed"; return 1; }
  log "→ yangi versiya $(sed -n 1p RELEASE | cut -c1-7): $(sed -n 3p RELEASE)"

  # Zaxira: .env, tmp/ va loglarga tegilmaydi
  mkdir -p "$APP_DIR"
  rm -rf "$STATE/backup" && mkdir -p "$STATE/backup"
  for x in app.cjs server.mjs package.json VERSION migrations assets web; do
    [[ -e "$APP_DIR/$x" ]] && cp -a "$APP_DIR/$x" "$STATE/backup/"
  done
  install_from() {
    local src="$1"
    rm -rf "$APP_DIR/migrations" "$APP_DIR/assets" "$APP_DIR/web"
    cp -a "$src"/. "$APP_DIR/"
    mkdir -p "$APP_DIR/tmp" && touch "$APP_DIR/tmp/restart.txt"
  }
  install_from "$REPO_DIR/app"

  if [[ -n "$DEPLOY_URL" ]]; then
    local want; want="$(cat "$REPO_DIR/app/VERSION")"
    for _ in $(seq 1 12); do
      curl -fsS --max-time 10 "$DEPLOY_URL/health" 2>/dev/null | grep -qF "$want" && { echo "$remote" > "$STATE/current"; rm -f "$STATE/failed"; log "✓ ishlayapti: $want"; return 0; }
      sleep 5
    done
    log "✗ health javob bermadi — eski versiya tiklandi"
    if [[ -f "$STATE/backup/app.cjs" ]]; then install_from "$STATE/backup"; fi
    echo "$remote" > "$STATE/failed"
    return 1
  fi
  echo "$remote" > "$STATE/current"; log "✓ o'rnatildi (DEPLOY_URL yo'q — health tekshirilmadi)"
}
main "$@"
