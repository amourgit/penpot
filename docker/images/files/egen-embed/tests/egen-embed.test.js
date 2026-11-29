import { bindNavigation } from "@egen-civitas/esm-embed-client"
import { beforeAll, describe, expect, it, vi } from "vitest"

let embed
beforeAll(async () => {
  globalThis.__EGEN_EMBED_TEST__ = true
  embed = await import("../src/egen-embed.js")
})

function fakeWindow(hash = "#/dashboard/projects?team-id=1", inIframe = true) {
  const listeners = {}
  const win = {
    location: { hash },
    document: { title: "Penpot" },
    addEventListener: (type, fn) => (listeners[type] = fn),
    removeEventListener: (type) => delete listeners[type],
    fire: (type) => listeners[type]?.(),
    listeners,
  }
  win.self = win
  win.top = inIframe ? {} : win
  return win
}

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
      // Le vrai `navigation.bind` du SDK sur un hôte factice : on teste l'adaptateur de Penpot ET la logique du SDK.
      bind: (adapter) => bindNavigation(client, adapter),
    },
    goto: (path) => goto({ path, seq: 1 }),
  }
  return client
}

const origins = (hostOrigins) => async () => ({ ok: true, json: async () => ({ hostOrigins }) })
const SHELL = ["https://egen.exemple.org"]

describe("client Penpot : navigation partagée", () => {
  it("nom de module = name de la déclaration publiée", () => {
    expect(embed.EGEN_MODULE_NAME).toBe("penpot")
  })

  it("hors iframe : rien n'est connecté", async () => {
    const connect = vi.fn()
    await embed.start({ win: fakeWindow("", false), connect, fetchFn: origins(SHELL) })
    expect(connect).not.toHaveBeenCalled()
  })

  it("sans origine publiée (vide, 404, réseau) : aucune connexion, jamais *", async () => {
    const connect = vi.fn()
    await embed.start({ win: fakeWindow(), connect, fetchFn: origins([]) })
    await embed.start({ win: fakeWindow(), connect, fetchFn: async () => ({ ok: false, json: async () => ({}) }) })
    await embed.start({ win: fakeWindow(), connect, fetchFn: async () => { throw new Error("réseau") } })
    expect(connect).not.toHaveBeenCalled()
  })

  it("annonce la page courante (remplacement) puis chaque changement de hash, avec le titre", async () => {
    const win = fakeWindow()
    const client = fakeClient()
    const connect = vi.fn(async () => client)
    await embed.start({ win, connect, fetchFn: origins(SHELL) })
    expect(connect).toHaveBeenCalledWith({ moduleName: "penpot", hostOrigins: SHELL, capabilities: ["navigation"] })
    expect(client.navigation.report).toHaveBeenNthCalledWith(1, "/dashboard/projects?team-id=1", { title: "Penpot", replace: true })
    win.location.hash = "#/workspace?file-id=9"
    win.fire("hashchange")
    expect(client.navigation.report).toHaveBeenNthCalledWith(2, "/workspace?file-id=9", { title: "Penpot" })
  })

  it("un hashchange sans changement de chemin n'est pas ré-annoncé", async () => {
    const win = fakeWindow()
    const client = fakeClient()
    await embed.start({ win, connect: async () => client, fetchFn: origins(SHELL) })
    win.fire("hashchange")
    expect(client.navigation.report).toHaveBeenCalledTimes(1)
  })

  it("applique un goto du Core au hash, seulement interne et différent, sans écho vers le Core", async () => {
    const win = fakeWindow()
    const client = fakeClient()
    await embed.start({ win, connect: async () => client, fetchFn: origins(SHELL) })
    client.goto("/workspace?file-id=2")
    expect(win.location.hash).toBe("/workspace?file-id=2")
    win.fire("hashchange") // le navigateur déclenche hashchange après le goto
    expect(client.navigation.report).toHaveBeenCalledTimes(1) // pas d'écho : le Core connaît déjà ce chemin
    client.goto("https://evil.example")
    client.goto("//evil.example")
    expect(win.location.hash).toBe("/workspace?file-id=2")
  })

  it("capacité refusée ou hôte absent : client fermé, aucun écouteur", async () => {
    for (const opts of [{ connected: false }, { granted: false }]) {
      const win = fakeWindow()
      const client = fakeClient(opts)
      await embed.start({ win, connect: async () => client, fetchFn: origins(SHELL) })
      expect(client.close).toHaveBeenCalled()
      expect(win.listeners.hashchange).toBeUndefined()
    }
  })

  it("l'arrêt retire l'écouteur et ferme le client", async () => {
    const win = fakeWindow()
    const client = fakeClient()
    const stop = await embed.start({ win, connect: async () => client, fetchFn: origins(SHELL) })
    stop()
    expect(win.listeners.hashchange).toBeUndefined()
    expect(client.close).toHaveBeenCalled()
  })
})
