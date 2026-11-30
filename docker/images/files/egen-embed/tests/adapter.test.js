import { describe, expect, it, vi } from "vitest"
import { createPenpotAdapter, currentPath, openPath, watchHistory } from "../src/adapter.js"
import { fakeWindow } from "./fake-window.js"

describe("currentPath : la page de Penpot est dans la query-string", () => {
  it("chemin de base + requête (jamais le hash)", () => {
    const win = fakeWindow({ url: "https://penpot.exemple.org/?screen=workspace&team-id=t1&file-id=f1&page-id=p1#ignore" })
    expect(currentPath(win)).toBe("/?screen=workspace&team-id=t1&file-id=f1&page-id=p1")
  })
})

describe("watchHistory : observer ce que fait le routeur de Penpot", () => {
  it("pushState et replaceState (qui ne déclenchent aucun événement) préviennent, après l'écriture de l'URL", () => {
    const win = fakeWindow()
    const seen = []
    watchHistory(win, () => seen.push(currentPath(win)))
    win.history.pushState(null, "", "/?screen=workspace&team-id=t1&file-id=f1")
    win.history.replaceState(null, "", "/?screen=workspace&team-id=t1&file-id=f1&page-id=p2")
    expect(seen).toEqual(["/?screen=workspace&team-id=t1&file-id=f1", "/?screen=workspace&team-id=t1&file-id=f1&page-id=p2"])
  })

  it("popstate (retour/avance du navigateur) prévient aussi", () => {
    const win = fakeWindow()
    const notify = vi.fn()
    watchHistory(win, notify)
    win.dispatchEvent(new win.PopStateEvent("popstate"))
    expect(notify).toHaveBeenCalledTimes(1)
  })

  it("Penpot continue de fonctionner normalement : mêmes effets, mêmes valeurs de retour", () => {
    const win = fakeWindow()
    watchHistory(win, () => undefined)
    win.history.pushState({ k: 1 }, "", "/?screen=viewer")
    expect(win.url()).toBe("/?screen=viewer")
    expect(win.history.state).toEqual({ k: 1 })
    expect(win.entries).toHaveLength(2)
  })

  it("l'arrêt retire l'écouteur et restitue les méthodes d'origine", () => {
    const win = fakeWindow()
    const { pushState, replaceState } = win.history
    const notify = vi.fn()
    const stop = watchHistory(win, notify)
    expect(win.history.pushState).not.toBe(pushState)
    stop()
    expect(win.history.pushState).toBe(pushState)
    expect(win.history.replaceState).toBe(replaceState)
    expect(win.listenerCount("popstate")).toBe(0)
    win.history.pushState(null, "", "/?screen=x")
    expect(notify).not.toHaveBeenCalled()
  })

  it("si quelqu'un a re-surchargé la méthode depuis, l'arrêt ne l'écrase pas", () => {
    const win = fakeWindow()
    const stop = watchHistory(win, () => undefined)
    const other = vi.fn()
    win.history.pushState = other
    stop()
    expect(win.history.pushState).toBe(other)
  })
})

describe("openPath : ouvrir une page dans Penpot à la demande du Core", () => {
  it("remplace l'entrée courante (pas d'entrée en plus) puis déclenche popstate, que Penpot relit", () => {
    const win = fakeWindow()
    const popstate = vi.fn((event) => popstate.urls.push(win.url()))
    popstate.urls = []
    win.addEventListener("popstate", popstate)
    openPath(win, "/?screen=workspace&team-id=t1&file-id=f9")
    expect(win.entries).toHaveLength(1)
    expect(win.url()).toBe("/?screen=workspace&team-id=t1&file-id=f9")
    expect(popstate).toHaveBeenCalledTimes(1)
    expect(popstate.urls).toEqual(["/?screen=workspace&team-id=t1&file-id=f9"]) // l'URL est écrite AVANT l'événement
  })
})

describe("createPenpotAdapter", () => {
  it("expose la page, le titre, et ouvre les pages demandées", () => {
    const win = fakeWindow()
    const adapter = createPenpotAdapter(win)
    expect(adapter.current()).toBe("/?screen=dashboard-projects&team-id=t1")
    expect(adapter.title()).toBe("Penpot")
    adapter.go("/?screen=workspace&team-id=t1&file-id=f1")
    expect(adapter.current()).toBe("/?screen=workspace&team-id=t1&file-id=f1")
    expect(adapter.isKnown).toBeUndefined() // la 404 de Penpot est un état interne de son SPA (non détectable de l'extérieur)
  })
})
