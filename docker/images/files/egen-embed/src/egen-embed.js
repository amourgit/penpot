import { connectToEgen } from "@egen-civitas/esm-embed-client"
import { hashToAppPath, safeAppPath } from "./paths.js"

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
 * Connecte Penpot au Core EGEN : navigation partagée (protocole v2). Sans effet hors iframe ou sans origine publiée.
 * Injectable pour les tests ; retourne une fonction d'arrêt.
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

  let lastPath = null
  const report = (replace) => {
    const path = hashToAppPath(win.location.hash)
    if (path === lastPath && !replace) return
    lastPath = path
    const options = { title: win.document.title }
    if (replace) options.replace = true
    void egen.navigation.report(path, options).catch(() => undefined)
  }
  const onHashChange = () => report(false)
  win.addEventListener("hashchange", onHashChange)
  report(true)

  const unsubscribe = egen.navigation.onGoto(({ path }) => {
    const target = safeAppPath(path)
    if (target && hashToAppPath(win.location.hash) !== target) {
      lastPath = target // déjà connu du Core : pas d'écho en retour
      win.location.hash = target
    }
  })

  return () => {
    win.removeEventListener("hashchange", onHashChange)
    void Promise.resolve(unsubscribe).then((off) => off(), noop)
    egen.close()
  }
}

if (typeof window !== "undefined" && !globalThis.__EGEN_EMBED_TEST__) void start()
