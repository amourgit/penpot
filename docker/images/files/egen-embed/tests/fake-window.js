// Faux `window` de Penpot : un historique qui se comporte comme le vrai (pushState / replaceState écrivent l'URL SANS
// déclencher d'événement ; popstate n'est émis que par le navigateur ou à la main), sans navigateur.
export class FakePopStateEvent {
  constructor(type, init = {}) {
    this.type = type
    this.state = init.state ?? null
  }
}

export function fakeWindow({ url = "https://penpot.exemple.org/?screen=dashboard-projects&team-id=t1", inIframe = true } = {}) {
  let current = new URL(url)
  const entries = [url]
  const listeners = {}
  const win = {
    location: {
      get pathname() { return current.pathname },
      get search() { return current.search },
      get hash() { return current.hash },
    },
    document: { title: "Penpot" },
    history: {
      state: null,
      pushState(state, _title, target) {
        current = new URL(target, current)
        this.state = state
        entries.push(current.href)
      },
      replaceState(state, _title, target) {
        current = new URL(target, current)
        this.state = state
        entries[entries.length - 1] = current.href
      },
    },
    PopStateEvent: FakePopStateEvent,
    addEventListener(type, fn) { (listeners[type] ??= new Set()).add(fn) },
    removeEventListener(type, fn) { listeners[type]?.delete(fn) },
    dispatchEvent(event) { listeners[event.type]?.forEach((fn) => fn(event)); return true },
    listenerCount: (type) => listeners[type]?.size ?? 0,
    entries,
    url: () => current.pathname + current.search,
  }
  win.self = win
  win.top = inIframe ? {} : win
  return win
}
