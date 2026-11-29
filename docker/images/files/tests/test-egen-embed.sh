#!/usr/bin/env bash
# SPDX-License-Identifier: MPL-2.0
#
# EGEN: tests of the SDK client wiring done by nginx-entrypoint.sh: /egen-host-origins.json and the
# idempotent loader line appended to js/config.js (see "SDK client for shared navigation" there).
#
# Runs the REAL entrypoint against a sandbox (absolute /etc/nginx and /tmp paths are rewritten into a
# temporary directory; the web root is redirected with EGEN_WWW_DIR). Needs bash and envsubst (gettext).
#
# Usage: docker/images/files/tests/test-egen-embed.sh

set -u

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
FILES="$(dirname "$HERE")"
command -v envsubst >/dev/null || { echo "envsubst (gettext) is required" >&2; exit 2; }

ROOT="$(mktemp -d)"
trap 'rm -rf "$ROOT"' EXIT
PASS=0
FAIL=0
ok() { PASS=$((PASS + 1)); echo "  ok   $1"; }
ko() { FAIL=$((FAIL + 1)); echo "  FAIL $1"; }

# Sandbox with a web root holding js/config.js (and the bundle unless NOBUNDLE=1). Reuses $SB when KEEP=1.
run_entrypoint() {
    if [ "${KEEP:-0}" != 1 ]; then
        SB="$(mktemp -d -p "$ROOT")"
        mkdir -p "$SB/etc/nginx/overrides/"{main.d,http.d,server.d,assets.d,location.d} "$SB/tmp" "$SB/www/js"
        for f in nginx.conf.template:nginx.conf.template nginx-resolvers.conf.template:resolvers.conf.template \
                 nginx-admin-console-locations.conf.template:nginx-admin-console-locations.conf.template \
                 nginx-mcp-locations.conf.template:nginx-mcp-locations.conf.template \
                 nginx-security-headers.conf.template:nginx-security-headers.conf.template \
                 egen-config.json.template:egen-config.json.template; do
            cp "$FILES/${f%%:*}" "$SB/tmp/${f##*:}"
        done
        cp "$FILES/nginx-external-locations.conf" "$SB/etc/nginx/overrides/location.d/external-locations.conf"
        echo 'var penpotFlags = "x";' > "$SB/www/js/config.js"
        [ "${NOBUNDLE:-0}" = 1 ] || echo '/* bundle */' > "$SB/www/js/egen-embed.js"
        sed -e 's#/etc/nginx#@@ETC@@#g' -e 's#/tmp/#@@TMP@@/#g' -e 's#/var/www/app#@@WWW@@#g' \
            -e "s#@@ETC@@#$SB/etc/nginx#g" -e "s#@@TMP@@#$SB/tmp#g" -e "s#@@WWW@@#$SB/www#g" \
            "$FILES/nginx-entrypoint.sh" > "$SB/entrypoint.sh"
    fi
    env -i PATH="$PATH" HOME="$SB" PENPOT_FLAGS="disable-admin-console" EGEN_WWW_DIR="$SB/www" "$@" bash "$SB/entrypoint.sh" true >"$SB/out.log" 2>"$SB/err.log"
    RC=$?
    HOSTS="$SB/etc/nginx/egen-host-origins.json"
    CFGJS="$SB/www/js/config.js"
}
loaders() { grep -c '/\* egen-embed \*/' "$CFGJS"; }

echo "1. sans PENPOT_FRAME_ANCESTORS : ni origines ni chargeur (comportement upstream)"
run_entrypoint PENPOT_PUBLIC_URI="https://design.example.org"
[ $RC -eq 0 ] && ok "entrypoint terminé (rc=0)" || ko "rc=$RC : $(cat "$SB/err.log")"
[ ! -f "$HOSTS" ] && ok "aucun fichier d'origines" || ko "origines publiées à tort"
[ "$(loaders)" = 0 ] && ok "config.js sans chargeur" || ko "chargeur présent à tort"

echo "2. avec opt-in : origines exactes publiées, un seul chargeur"
run_entrypoint PENPOT_FRAME_ANCESTORS="https://core.example.org http://localhost:9000" PENPOT_PUBLIC_URI="https://design.example.org"
[ $RC -eq 0 ] && ok "rc=0" || ko "rc=$RC : $(cat "$SB/err.log")"
[ "$(cat "$HOSTS" 2>/dev/null)" = '{ "hostOrigins": ["https://core.example.org", "http://localhost:9000"] }' ] && ok "origines exactes, dans l'ordre" || ko "origines : $(cat "$HOSTS" 2>/dev/null)"
[ "$(loaders)" = 1 ] && ok "un chargeur dans config.js" || ko "chargeurs : $(loaders)"
grep -q 'window.self!==window.top' "$CFGJS" && ok "chargeur limité aux iframes" || ko "chargeur non limité aux iframes"
grep -Eq 's.src="/js/egen-embed.js\?v=[0-9a-f]{12}"' "$CFGJS" && ok "bundle versionné par empreinte (cache-busting)" || ko "version du bundle"
grep -q 'var penpotFlags' "$CFGJS" && ok "contenu d'origine de config.js conservé" || ko "config.js altéré"

echo "3. redémarrage : toujours un seul chargeur (idempotent)"
KEEP=1 run_entrypoint PENPOT_FRAME_ANCESTORS="https://core.example.org" PENPOT_PUBLIC_URI="https://design.example.org"
KEEP=1 run_entrypoint PENPOT_FRAME_ANCESTORS="https://core.example.org" PENPOT_PUBLIC_URI="https://design.example.org"
[ "$(loaders)" = 1 ] && ok "un seul chargeur après deux redémarrages" || ko "chargeurs : $(loaders)"

echo "4. opt-in retiré au redémarrage : chargeur et origines supprimés"
KEEP=1 run_entrypoint PENPOT_PUBLIC_URI="https://design.example.org"
[ "$(loaders)" = 0 ] && [ ! -f "$HOSTS" ] && ok "tout retiré" || ko "résidus : chargeurs=$(loaders)"
grep -q 'var penpotFlags' "$CFGJS" && ok "config.js d'origine intact" || ko "config.js altéré"

echo "5. origines avec joker : ignorées par le client (postMessage exige une origine exacte)"
run_entrypoint PENPOT_FRAME_ANCESTORS="https://*.example.org https://core.example.org" PENPOT_PUBLIC_URI="https://design.example.org"
[ "$(cat "$HOSTS" 2>/dev/null)" = '{ "hostOrigins": ["https://core.example.org"] }' ] && ok "joker écarté, origine exacte gardée" || ko "origines : $(cat "$HOSTS" 2>/dev/null)"
run_entrypoint PENPOT_FRAME_ANCESTORS="https://*.example.org" PENPOT_PUBLIC_URI="https://design.example.org"
[ $RC -eq 0 ] && [ ! -f "$HOSTS" ] && [ "$(loaders)" = 0 ] && ok "jokers seuls : navigation partagée désactivée, démarrage OK" || ko "rc=$RC"
grep -q 'no exact origin' "$SB/err.log" && ok "avertissement explicite" || ko "pas d'avertissement"

echo "6. origines dédoublonnées"
run_entrypoint PENPOT_FRAME_ANCESTORS="https://core.example.org https://core.example.org" PENPOT_PUBLIC_URI="https://design.example.org"
[ "$(cat "$HOSTS" 2>/dev/null)" = '{ "hostOrigins": ["https://core.example.org"] }' ] && ok "doublon écarté" || ko "origines : $(cat "$HOSTS" 2>/dev/null)"

echo "7. bundle absent de l'image : pas de chargeur (jamais un chargeur orphelin)"
NOBUNDLE=1 run_entrypoint PENPOT_FRAME_ANCESTORS="https://core.example.org" PENPOT_PUBLIC_URI="https://design.example.org"
[ $RC -eq 0 ] && [ "$(loaders)" = 0 ] && [ ! -f "$HOSTS" ] && ok "rien d'injecté" || ko "rc=$RC chargeurs=$(loaders)"

echo "8. origine invalide : refus de démarrer (inchangé)"
run_entrypoint PENPOT_FRAME_ANCESTORS="*"
[ $RC -ne 0 ] && ok "rc=$RC" || ko "démarrage accepté avec *"

echo "9. nginx.conf.template : /egen-host-origins.json servi par alias, sans cache, jamais le repli SPA"
BLOCK="$(sed -n '/location = \/egen-host-origins.json {/,/}/p' "$FILES/nginx.conf.template")"
echo "$BLOCK" | grep -q 'alias /etc/nginx/egen-host-origins.json;' && ok "alias vers le fichier généré" || ko "alias"
echo "$BLOCK" | grep -q 'Cache-Control "no-store"' && ok "Cache-Control no-store" || ko "cache"
echo "$BLOCK" | grep -q 'nginx-security-headers.conf' && ok "en-têtes de sécurité conservés" || ko "en-têtes"

echo
echo "Résultat : $PASS ok, $FAIL échec(s)"
[ "$FAIL" -eq 0 ]
