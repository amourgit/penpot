import { describe, expect, it } from "vitest"
import { hashToAppPath } from "../src/paths.js"

describe("hashToAppPath : hash de Penpot → chemin vu par le Core", () => {
  it("retire le # et garde chemin + requête", () => {
    expect(hashToAppPath("#/dashboard/projects?team-id=abc")).toBe("/dashboard/projects?team-id=abc")
    expect(hashToAppPath("#/workspace?file-id=1&page-id=2")).toBe("/workspace?file-id=1&page-id=2")
  })
  it("hash vide ou absent : racine", () => {
    for (const v of ["", "#", undefined, null, 5]) expect(hashToAppPath(v)).toBe("/")
  })
  it("ajoute la barre initiale manquante", () => {
    expect(hashToAppPath("#dashboard")).toBe("/dashboard")
  })
})
