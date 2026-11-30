// Adaptateur de navigation de Penpot pour `egen.navigation.bind` (SDK).
//
// Le routeur de Penpot (`app.util.browser-history`) range la page dans la QUERY-STRING (`/?screen=workspace&team-id=…&file-id=…`),
// pas dans le hash, et n'écrit l'URL que par `history.pushState` / `history.replaceState` : ces appels ne déclenchent AUCUN
// événement du navigateur (ni `hashchange`, ni `popstate`). Pour voir changer la page, il faut donc observer ces deux
// méthodes. Dans l'autre sens, Penpot relit son URL sur `popstate` : pour lui ouvrir une page, on écrit l'URL puis on
// déclenche ce même événement.

const MARK = Symbol.for("egen.penpot.history-patch")

/** Page courante vue par le Core : chemin de base + query-string (Penpot ne met rien d'autre dans l'URL). */
export function currentPath(win) {
  return `${win.location.pathname}${win.location.search}`
}

/**
 * Observe les changements de page faits par Penpot (`pushState`, `replaceState`) et par le navigateur (`popstate`).
 * Retourne le désabonnement, qui restitue les méthodes d'origine tant que personne ne les a re-surchargées depuis.
 */
export function watchHistory(win, notify) {
  const history = win.history
  const wrap = (original) =>
    function patched(...args) {
      const result = original.apply(this, args)
      notify() // l'URL est déjà à jour (écriture synchrone) : `current()` lit la nouvelle page
      return result
    }

  const originalPush = history.pushState
  const originalReplace = history.replaceState
  const push = wrap(originalPush)
  const replace = wrap(originalReplace)
  push[MARK] = replace[MARK] = true
  history.pushState = push
  history.replaceState = replace
  win.addEventListener("popstate", notify)

  return () => {
    win.removeEventListener("popstate", notify)
    if (history.pushState === push) history.pushState = originalPush
    if (history.replaceState === replace) history.replaceState = originalReplace
  }
}

/** Ouvre `path` dans Penpot, SANS ajouter d'entrée d'historique (le Core gère ses propres entrées). */
export function openPath(win, path) {
  win.history.replaceState(win.history.state, "", path)
  const PopState = win.PopStateEvent ?? globalThis.PopStateEvent
  win.dispatchEvent(new PopState("popstate", { state: win.history.state }))
}

export function createPenpotAdapter(win = window) {
  return {
    current: () => currentPath(win),
    go: (path) => openPath(win, path),
    watch: (notify) => watchHistory(win, notify),
    title: () => win.document.title,
  }
}
