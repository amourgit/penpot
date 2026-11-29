// Penpot route avec le hash (`https://penpot.exemple.org/#/dashboard/projects?team-id=…`) : le « chemin de l'app » vu par
// le Core est la partie après `#`, commençant par `/` (navigation `hash` : le Core affiche `<base>#<chemin>`).

/** `#/dashboard/projects?team-id=x` → `/dashboard/projects?team-id=x` (`/` si vide). */
export function hashToAppPath(hash) {
  const raw = typeof hash === "string" ? hash.replace(/^#/, "") : ""
  if (!raw) return "/"
  return raw.startsWith("/") ? raw : `/${raw}`
}
