import { bindNavigation, createHistoryAdapter } from "@egen-civitas/esm-embed-client"
import { readFileSync } from "node:fs"
import { beforeAll, describe, expect, it, vi } from "vitest"
import { fakeWindow } from "./fake-window.js"

let embed
beforeAll(async () => {
  globalThis.__EGEN_EMBED_TEST__ = true
  embed = await import("../src/egen-embed.js")
})

function fakeClient({ connected = true, granted = true } = {}) {
  let goto
  const client = {
    connected,
    has: () => granted,
    close: vi.fn(),
    navigation: {
      report: vi.fn(async () => undefined),
      notFound: vi.fn(async () => undefined),
      onGoto: vi.fn(async (cb) => {
        goto = cb
        return () => undefined
      }),
      // Le vrai `bindHistory` du SDK sur un hôte factice : on teste ce que Penpot en fait ET la logique du SDK.
      bindHistory: (options) => bindNavigation(client, createHistoryAdapter(options)),
    },
    goto: (path) => goto({ path, seq: 1 }),
  }
  return client
}

const origins = (hostOrigins) => async () => ({ ok: true, json: async () => ({ hostOrigins }) })
const SHELL = ["https://egen.exemple.org"]
const quiet = () => ({ warn: vi.fn() })

describe("client Penpot : navigation partagée (routeur à query-string)", () => {
  it("nom de module = name de la déclaration que l'image publie (egen-config.json) : une seule vérité, jamais deux noms", () => {
    const template = JSON.parse(readFileSync(new URL("../../egen-config.json.template", import.meta.url), "utf8"))
    expect(embed.EGEN_MODULE_NAME).toBe(template.name)
    expect(embed.EGEN_MODULE_NAME).toBe("penpot")
  })

  it("hors iframe : rien n'est connecté, rien n'est journalisé", async () => {
    const connect = vi.fn()
    const log = quiet()
    await embed.start({ win: fakeWindow({ inIframe: false }), connect, fetchFn: origins(SHELL), log })
    expect(connect).not.toHaveBeenCalled()
    expect(log.warn).not.toHaveBeenCalled()
  })

  it("sans origine publiée (vide, 404, réseau) : aucune connexion, jamais *, et la cause est journalisée", async () => {
    const connect = vi.fn()
    const log = quiet()
    await embed.start({ win: fakeWindow(), connect, fetchFn: origins([]), log })
    await embed.start({ win: fakeWindow(), connect, fetchFn: async () => ({ ok: false, json: async () => ({}) }), log })
    await embed.start({ win: fakeWindow(), connect, fetchFn: async () => { throw new Error("réseau") }, log })
    expect(connect).not.toHaveBeenCalled()
    expect(log.warn).toHaveBeenCalledTimes(3)
    expect(log.warn.mock.calls[0][0]).toMatch(/\[egen\].*aucune origine du Shell/)
  })

  it("Shell muet : client fermé, aucun patch de l'historique, pas de doublon avec le diagnostic du SDK", async () => {
    const win = fakeWindow()
    const push = win.history.pushState
    const client = fakeClient({ connected: false })
    const log = quiet()
    await embed.start({ win, connect: async () => client, fetchFn: origins(SHELL), log })
    expect(client.close).toHaveBeenCalled()
    expect(log.warn).not.toHaveBeenCalled() // le SDK explique le délai dépassé (nom du module, origines, URL déclarée)
    expect(win.history.pushState).toBe(push)
  })

  it("capacité refusée : client fermé, cause journalisée, aucun patch de l'historique", async () => {
    const win = fakeWindow()
    const push = win.history.pushState
    const client = fakeClient({ granted: false })
    const log = quiet()
    await embed.start({ win, connect: async () => client, fetchFn: origins(SHELL), log })
    expect(client.close).toHaveBeenCalled()
    expect(log.warn.mock.calls[0][0]).toMatch(/capacité « navigation »/)
    expect(win.history.pushState).toBe(push)
  })

  it("se connecte avec le nom déclaré et la seule capacité navigation", async () => {
    const connect = vi.fn(async () => fakeClient())
    await embed.start({ win: fakeWindow(), connect, fetchFn: origins(SHELL), log: quiet() })
    expect(connect).toHaveBeenCalledWith({ moduleName: "penpot", hostOrigins: SHELL, capabilities: ["navigation"] })
  })

  it("annonce la page d'ouverture (remplacement, avec le titre), puis chaque page ouverte par Penpot", async () => {
    const win = fakeWindow()
    const client = fakeClient()
    await embed.start({ win, connect: async () => client, fetchFn: origins(SHELL), log: quiet() })
    expect(client.navigation.report).toHaveBeenNthCalledWith(1, "/?screen=dashboard-projects&team-id=t1", { replace: true, title: "Penpot" })
    // L'éditeur : Penpot écrit l'URL par pushState, sans aucun événement — c'est le cas qui ne passait pas.
    win.history.pushState(null, "", "/?screen=workspace&team-id=t1&file-id=f1&page-id=p1")
    expect(client.navigation.report).toHaveBeenNthCalledWith(2, "/?screen=workspace&team-id=t1&file-id=f1&page-id=p1", { title: "Penpot" })
    win.history.replaceState(null, "", "/?screen=workspace&team-id=t1&file-id=f1&page-id=p2")
    expect(client.navigation.report).toHaveBeenNthCalledWith(3, "/?screen=workspace&team-id=t1&file-id=f1&page-id=p2", { title: "Penpot" })
    expect(client.navigation.report).toHaveBeenCalledTimes(3)
  })

  it("goto du Core : Penpot ouvre la page (popstate), sans entrée d'historique en plus et sans écho vers le Core", async () => {
    const win = fakeWindow()
    const client = fakeClient()
    const reread = vi.fn()
    await embed.start({ win, connect: async () => client, fetchFn: origins(SHELL), log: quiet() })
    win.addEventListener("popstate", () => reread(win.url())) // ce que fait le routeur de Penpot
    client.goto("/?screen=workspace&team-id=t1&file-id=f2")
    expect(win.url()).toBe("/?screen=workspace&team-id=t1&file-id=f2")
    expect(reread).toHaveBeenCalledWith("/?screen=workspace&team-id=t1&file-id=f2")
    expect(win.entries).toHaveLength(1)
    expect(client.navigation.report).toHaveBeenCalledTimes(1) // l'annonce d'ouverture seulement : le Core connaît cette page
  })

  it("chemins non internes demandés par le Core : ignorés", async () => {
    const win = fakeWindow()
    const client = fakeClient()
    await embed.start({ win, connect: async () => client, fetchFn: origins(SHELL), log: quiet() })
    const before = win.url()
    for (const bad of ["https://evil.example", "//evil.example", "javascript:alert(1)", "/a\\b"]) client.goto(bad)
    expect(win.url()).toBe(before)
  })

  it("l'arrêt restitue l'historique de Penpot et ferme le client", async () => {
    const win = fakeWindow()
    const push = win.history.pushState
    const client = fakeClient()
    const stop = await embed.start({ win, connect: async () => client, fetchFn: origins(SHELL), log: quiet() })
    stop()
    expect(win.history.pushState).toBe(push)
    expect(win.listenerCount("popstate")).toBe(0)
    expect(client.close).toHaveBeenCalled()
  })
})
