# Déployer Penpot pour EGEN

Penpot (version **2.19.3**) à déployer à une adresse propre, pour être embarqué dans le Core
(déclaration publiée à `/egen-config.json`, voir plus bas). On utilise les **images officielles** `penpotapp/*` ; le frontend
utilise une **image dérivée locale** `egen-penpot-frontend` (`Dockerfile.frontend` ici) qui cuit les
deux fichiers nginx du fork — `PENPOT_FRAME_ANCESTORS` (embarquement en iframe). Les autres services
(backend, admin-console, mcp, exporter, postgres, valkey) restent sur les images officielles.
Détail du pourquoi : `docs/technical-guide/configuration.md` (section « Embedding Penpot in another application »).

## Avant de commencer

- Docker + Docker Compose v2 ; un nom de domaine pour Penpot, **sous-domaine du même site que le Core**
  (`design.exemple.org` à côté de `core.exemple.org`) : le cookie de session fonctionne alors normalement dans l'iframe.
  Autre site : voir « Cas d'un autre site » plus bas.
- Un reverse proxy TLS devant `PENPOT_BIND` (`127.0.0.1:9001` par défaut) ; il doit laisser passer les WebSocket
  (en-têtes `Upgrade`/`Connection`) et accepter de gros corps de requête (imports : 350 Mo).

## Installation

```bash
cd docker/egen
cp .env.example .env
# Renseigner dans .env : PENPOT_PUBLIC_URI, PENPOT_FRAME_ANCESTORS (origine du Core), POSTGRES_PASSWORD,
# PENPOT_SECRET_KEY (openssl rand -base64 64). En HTTPS, retirer `disable-secure-session-cookies` de PENPOT_FLAGS.
docker compose build penpot-frontend   # image dérivée : officielle + nginx du fork
docker compose --profile dev up -d     # (--profile dev : Mailpit local pour le courrier)
docker compose exec penpot-backend python3 manage.py create-profile    # premier utilisateur
```

Le démarrage **échoue avec un message explicite** si `PENPOT_PUBLIC_URI`, `PENPOT_FRAME_ANCESTORS`, `PENPOT_SECRET_KEY`
ou `POSTGRES_PASSWORD` manque. Courrier : renseigner `PENPOT_SMTP_*` (ou `docker compose --profile dev up -d` pour un
Mailpit local).

## Essai en local (Core sur `http://localhost:8080`)

```bash
cd docker/egen
cp .env.local.example .env        # valeurs d'essai : origines du Core déjà renseignées
docker compose up -d
docker compose exec penpot-backend python3 manage.py create-profile
```

Penpot est alors sur `http://localhost:9001`. Côté Core : entrée `embed` avec `"manifest": "http://localhost:9001/egen-config.json"`.
`localhost` des deux côtés est le même *site* (le port ne compte pas) : la session fonctionne dans l'iframe.
Ce sont en revanche deux *origines* : `PENPOT_FRAME_ANCESTORS` doit contenir l'origine **exacte** du Core, telle
qu'elle s'affiche dans la barre d'adresse (`http://localhost:8080` ≠ `http://127.0.0.1:8080`).

## Vérifier l'embarquement

```bash
curl -sI https://design.exemple.org/ | grep -iE "x-frame-options|content-security-policy"
```

Attendu : **pas** de `X-Frame-Options`, et un `Content-Security-Policy: frame-ancestors 'self' https://core.exemple.org`.
Si `X-Frame-Options: SAMEORIGIN` apparaît encore, les fichiers montés ne sont pas pris en compte (chemins, ou image
d'une autre version).

## Connexion SSO (Keycloak / OpenID Connect)

Penpot délègue la connexion à Keycloak (realm `egen`, fédération OpenLDAP), comme Mattermost et le Core.
Le fournisseur OIDC est **natif** : pas de code à écrire, uniquement des variables `.env`.

### Côté Keycloak (une fois)

Créer un client dans le realm `egen` :

- `clientId` : `penpot` (client **confidentiel**, secret généré par Keycloak)
- `Standard flow` : activé ; `Direct access grants` : désactivé
- `Valid redirect URIs` : `https://design.exemple.org/api/auth/oidc/callback`
  (pour l'essai local : `http://design.egen.com/api/auth/oidc/callback`)
- `Valid post logout redirect URIs` : `https://design.exemple.org/*`

### Côté `.env`

```bash
EGEN_OIDC_ENABLE=true
EGEN_OIDC_KEYCLOAK_URL=http://auth.egen.com/authentification   # sans le realm
EGEN_OIDC_REALM=egen
EGEN_OIDC_PENPOT_CLIENT_ID=penpot
EGEN_OIDC_PENPOT_CLIENT_SECRET=<secret du client Keycloak>
EGEN_OIDC_BUTTON_TEXT=EGEN
PENPOT_OIDC_ALLOWED_HOSTS=auth.egen.com 192.168.1.77           # hôtes joignables par le backend (SSRF), séparés par des ESPACES
```

Les endpoints OIDC (`/auth`, `/token`, `/userinfo`, `/certs`) sont **dérivés** de
`EGEN_OIDC_KEYCLOAK_URL` + `EGEN_OIDC_REALM` : déplacer Keycloak ne demande qu'une édition du `.env`.

Effets : le bouton « EGEN » apparaît sur l'écran de login, `enable-login-with-oidc` et
`enable-oidc-registration` (enregistrement à la volée) sont ajoutés à `PENPOT_FLAGS`.
Laisser `EGEN_OIDC_ENABLE` vide pour revenir à l'écran de login classique.

```bash
docker compose up -d penpot-backend   # suffit : seul le backend parle à Keycloak
```

Vérification sans navigateur :

```bash
curl -s -X POST http://design.egen.com/api/auth/oidc \
  -H 'Content-Type: application/json' -d '{"provider":"oidc"}'
# → {"redirect-uri": "http://auth.egen.com/.../auth?client_id=penpot&..."}
```

## Diagnostic : l'iframe est vide, ou « localhost n'autorise pas la connexion »

Ce message du navigateur est celui d'une iframe **refusée par Penpot**. Un script interroge Penpot comme le fait le
navigateur et dit précisément pourquoi :

```bash
docker/egen/check-embedding.sh http://localhost:9001 http://localhost:8080
#                              └─ adresse de Penpot   └─ origine du Core (barre d'adresse)
```

Il distingue : Penpot qui ne tourne pas (connexion refusée), `X-Frame-Options` encore présent (Penpot lancé **sans** les
fichiers de ce fork, ou `PENPOT_FRAME_ANCESTORS` absent), une origine du Core non autorisée (`localhost` ≠ `127.0.0.1`,
`http` ≠ `https`, port), une redirection vers une autre adresse. Il se teste lui-même :
`bash docker/egen/tests/test-check-embedding.sh`.

## Dépannage

**Ouvrir le Core sur `http://localhost:8080`, pas sur `http://0.0.0.0:8080`.** `yarn start:prod` affiche
`http://0.0.0.0:8080` : c'est l'adresse d'écoute (toutes les interfaces), pas une adresse de navigation. Sous `0.0.0.0` le
navigateur est sur un autre *site* que `localhost:9001` (la session Penpot ne passe pas dans l'iframe) et c'est une origine
distincte à autoriser dans `PENPOT_FRAME_ANCESTORS`. Le journal du frontend Penpot montre l'origine réelle : le
`Referer` des requêtes (`docker compose logs penpot-frontend`).

**Le backend redémarre en boucle : `password authentication failed for user "penpot"`.** Postgres n'applique
`POSTGRES_PASSWORD` qu'à la **création** du volume : si `.env` a changé depuis le premier démarrage, la base garde l'ancien
mot de passe. Les symptômes : `docker compose ps` montre `penpot-backend` / `penpot-admin-console` en redémarrage, et le
frontend journalise des `502` sur `/ws/notifications` (l'interface ne se charge pas). Deux remèdes :

```bash
# Sans perdre de données : aligner la base sur le mot de passe de .env (remplacer essai-local par POSTGRES_PASSWORD)
docker compose exec penpot-postgres psql -U penpot -d penpot -c "ALTER USER penpot WITH PASSWORD 'essai-local';"
docker compose restart penpot-backend penpot-admin-console

# Essai jetable (EFFACE la base et les fichiers) : repartir de zéro
docker compose down -v && docker compose up -d
```

`check-embedding.sh` détecte ce cas (« le BACKEND de Penpot ne répond pas ») en plus des refus d'embarquement.

## Cas d'un autre site que le Core

Ajouter `enable-cors` à `PENPOT_FLAGS` (cookie `SameSite=None`) et garder `secure-session-cookies` (HTTPS obligatoire).
Les navigateurs qui bloquent les cookies tiers peuvent malgré tout empêcher la connexion dans l'iframe : préférer un
sous-domaine du même site.

## Mettre à jour

L'image frontend dérivée doit correspondre à la version des images officielles, et les fichiers nginx
du fork à celle des images :

1. `git fetch upstream --tags` puis `git rebase <nouveau-tag> egen` (résoudre les conflits éventuels dans
   `docker/images/files/nginx-entrypoint.sh` et `nginx-security-headers.conf.template`) ;
2. `bash docker/images/files/tests/test-frame-ancestors.sh` (doit afficher 0 échec) ;
3. `PENPOT_VERSION=<nouveau-tag>` dans `.env`, puis `docker compose pull && docker compose build penpot-frontend && docker compose up -d`.

## Sauvegarde

Volumes `penpot_postgres_v15` (base) et `penpot_assets` (fichiers) : à sauvegarder ensemble.

## Déclaration pour le Core (`/egen-config.json`)

Au démarrage, le frontend publie `/egen-config.json` (modèle : `docker/images/files/egen-config.json.template`,
rendu à **chaque** démarrage) quand `PENPOT_FRAME_ANCESTORS` est défini **et** que `PENPOT_PUBLIC_URI` est une
origine nue : `https://hote[:port]`, ou `http://localhost[:port]` pour un essai (le Core doit alors autoriser
http, `EGEN_EXTERNAL_ALLOW_HTTP=true`). `url` = `PENPOT_PUBLIC_URI` : c'est l'adresse chargée dans l'iframe.
Sinon rien n'est publié (404) et un avertissement est écrit dans les logs du conteneur.

Contenu fixe : nom `penpot`, route `penpot`, titre « Penpot », rail gauche, groupe « Conception », icône `PenTool`,
navigation `history` (le routeur de Penpot range la page dans la query-string, `/?screen=workspace&file-id=…`, écrite par `pushState`/`replaceState`), capacité `navigation` seule, droits d'iframe : téléchargements, modales,
verrouillage du pointeur, popups hors bac à sable, presse-papiers, plein écran. Le Core fige le SHA-256 de ce fichier :
toute modification du modèle impose `yarn external:sync` côté Core.

### Navigation partagée (client SDK)

Le frontend ClojureScript n'est **pas modifié**. Le client SDK (`docker/images/files/egen-embed/`, bundle esbuild
construit dans l'image par `Dockerfile.frontend`) est chargé par `js/config.js` **uniquement dans une iframe** :
il synchronise la navigation **dans les deux sens par le SDK** (`egen.navigation.bind`, une seule implémentation) : il annonce au Core la page courante (chemin + query-string de Penpot, ex. `/?screen=workspace&team-id=…&file-id=…`) et
applique les changements de page demandés par le Core (retour/avance, actualisation, lien partagé).

Le routeur de Penpot range la page dans la **query-string** et reste à la racine (`/?screen=workspace&team-id=…&file-id=…&page-id=…` :
seul `screen` et ses paramètres changent d'une page à l'autre). Il écrit l'URL par `history.pushState`/`replaceState`, qui ne
déclenchent **aucun** événement : le client utilise `egen.navigation.bindHistory()` du SDK, qui observe ces deux méthodes (et
`popstate`) sans changer le comportement de Penpot et traite le chemin **et** la query-string comme la page. Pour ouvrir une page à
la demande du Core, il remplace l'entrée courante puis déclenche `popstate`, que Penpot relit. Aucun code d'adaptation propre à
Penpot : si un paramètre ne devait pas compter comme une navigation (zoom, panneau…), `ignoreParams` l'écarte. **Si la navigation ne se synchronise pas**, ouvrir la console du navigateur : les deux côtés expliquent l'échec (préfixe `[egen]` / `[egen-embed]`).

| Où | Message | Cause et correction |
|---|---|---|
| console de l'iframe | `aucune origine du Shell publiée` | `PENPOT_FRAME_ANCESTORS` sans origine exacte (les jokers sont ignorés) |
| console de l'iframe | `aucune réponse du Shell en 5000 ms` | le Shell ne répond pas : voir les quatre vérifications listées dans le message (nom du module, origine du Shell, URL déclarée, hôte SDK v2) |
| console du **Core** | `l'app s'annonce « X » mais le Core attend « Y »` | la déclaration verrouillée côté Core est périmée (le nom publié par l'image a changé) : relancer `yarn external:sync` dans le Core |
| console du **Core** | `l'iframe parle depuis A alors que le Core attend B` | Penpot est ouvert depuis une autre URL que celle déclarée (`localhost` ≠ `127.0.0.1`…) : corriger l'`url` de l'entrée embed |
| console de l'iframe | `la capacité « navigation » n'est pas accordée` | droits approuvés du Core (`grants`) |

Le nom du module est celui de `egen-config.json` (`penpot`), vérifié par un test : le client et la déclaration ne peuvent pas diverger. Après toute reconstruction de l'image qui change la déclaration, relancer `yarn external:sync` dans le Core : son verrou fige le SHA-256 de la déclaration. Le démarrage du conteneur :

- publie `/egen-host-origins.json` = les origines **exactes** de `PENPOT_FRAME_ANCESTORS` (les entrées avec joker,
  `https://*.exemple.org`, sont ignorées : `postMessage` exige une origine exacte) ;
- ajoute à `js/config.js` **une** ligne de chargement (idempotente, retirée si l'opt-in est retiré) ;
- ne fait rien sans `PENPOT_FRAME_ANCESTORS` : comportement upstream exact.

Tests : `docker/images/files/tests/test-egen-embed.sh` (entrypoint et bloc nginx, 21 contrôles) et `npm test` dans
`docker/images/files/egen-embed/` (client, 10 tests ; la logique d'historique et les diagnostics sont testés dans le SDK).
