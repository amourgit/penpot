#!/usr/bin/env bash
# Les deux images frontend EGEN doivent embarquer les mêmes fichiers d'intégration.
set -euo pipefail
cd "$(dirname "$0")/.."
targets() { grep -E '^COPY ' "$1" | grep -E 'egen|nginx|config\.js' | tr ' ' '\n' | grep -E '^(/var/www/app/js/egen-embed\.js|/usr/local/bin/egen-guard\.sh|/tmp/.*\.template|/entrypoint\.sh|/var/www/app/)$' | sort -u; }
if diff <(targets Dockerfile.frontend) <(targets Dockerfile.frontend-full | grep -v '^$'); then
    echo "ok   mêmes fichiers EGEN dans Dockerfile.frontend et Dockerfile.frontend-full"
else
    echo "FAIL les images frontend EGEN divergent"; exit 1
fi
