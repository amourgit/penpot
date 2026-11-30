import { connectToEgen } from "@egen-civitas/esm-embed-client"

/** Nom de module EGEN (= `name` de /egen-config.json). */
export const EGEN_MODULE_NAME = "penpot"

/** Origines exactes du Shell autorisées, publiées au démarrage (nginx-entrypoint.sh : PENPOT_FRAME_ANCESTORS). */
export async function loadHostOrigins(fetchFn = fetch) {
  try {
    const response = await fetchFn("/egen-host-origins.json", { cache: "no-store" })
    if (!response.ok) return []
    const body = await response.json()
    return Array.isArray(body.hostOrigins) ? body.hostOrigins.filter((o) => typeof o === "string") : []
  } catch {
    return []
  }
}

/**
 * Connecte Penpot au Core EGEN : navigation partagée dans les deux sens (protocole v2), par le SDK
 * (`egen.navigation.bind`). Sans effet hors iframe ou sans origine publiée. Injectable pour les tests ; retourne l'arrêt.
 * Les causes d'inactivité sont journalisées (`console.warn`, préfixe `[egen]`) : une intégration muette est introuvable.
 */
export async function start({ win = window, connect = connectToEgen, fetchFn = fetch, log = console } = {}) {
  const noop = () => undefined
  if (win.self === win.top) return noop // hors du Core : Penpot autonome

  const hostOrigins = await loadHostOrigins(fetchFn)
  if (hostOrigins.length === 0) {
    log.warn("[egen] navigation partagée inactive : aucune origine du Shell publiée (/egen-host-origins.json vide : PENPOT_FRAME_ANCESTORS doit contenir au moins une origine exacte)")
    return noop
  }

  const egen = await connect({ moduleName: EGEN_MODULE_NAME, hostOrigins, capabilities: ["navigation"] })
  if (!egen.connected) {
    log.warn(`[egen] navigation partagée inactive : le Shell n'a pas répondu (origines autorisées : ${hostOrigins.join(", ")})`)
    egen.close()
    return noop
  }
  if (!egen.has("navigation")) {
    log.warn("[egen] navigation partagée inactive : la capacité « navigation » n'est pas accordée (droits approuvés du Core)")
    egen.close()
    return noop
  }

  // Le routeur de Penpot range la page dans la query-string (`/?screen=workspace&file-id=…`, toujours à la racine) et écrit
  // l'URL par pushState/replaceState, silencieux : le SDK observe l'historique (voir `bindHistory`), rien à adapter ici.
  const stopNavigation = await egen.navigation.bindHistory({ window: win })
  return () => {
    stopNavigation()
    egen.close()
  }
}

if (typeof window !== "undefined" && !globalThis.__EGEN_EMBED_TEST__) void start()
