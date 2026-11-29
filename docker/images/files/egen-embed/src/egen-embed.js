import { connectToEgen } from "@egen-civitas/esm-embed-client"
import { hashToAppPath } from "./paths.js"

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
 *
 * Penpot route avec le hash (`#/dashboard/projects?team-id=…`) : la page courante est le hash ; ouvrir une page, c'est
 * changer le hash (Penpot écoute `hashchange`). Le SDK ne laisse passer que des chemins internes et n'écho jamais.
 */
export async function start({ win = window, connect = connectToEgen, fetchFn = fetch } = {}) {
  const noop = () => undefined
  if (win.self === win.top) return noop
  const hostOrigins = await loadHostOrigins(fetchFn)
  if (hostOrigins.length === 0) return noop

  const egen = await connect({ moduleName: EGEN_MODULE_NAME, hostOrigins, capabilities: ["navigation"] })
  if (!egen.connected || !egen.has("navigation")) {
    egen.close()
    return noop
  }

  const stopNavigation = await egen.navigation.bind({
    current: () => hashToAppPath(win.location.hash),
    go: (path) => {
      win.location.hash = path
    },
    watch: (notify) => {
      win.addEventListener("hashchange", notify)
      return () => win.removeEventListener("hashchange", notify)
    },
    title: () => win.document.title,
  })

  return () => {
    stopNavigation()
    egen.close()
  }
}

if (typeof window !== "undefined" && !globalThis.__EGEN_EMBED_TEST__) void start()
