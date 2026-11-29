import { describe, expect, it } from "vitest"
import { hashToAppPath, safeAppPath } from "../src/paths.js"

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

describe("safeAppPath : navigation demandée par le Core", () => {
  it("accepte uniquement les chemins internes", () => {
    expect(safeAppPath("/dashboard/projects?team-id=1")).toBe("/dashboard/projects?team-id=1")
  })
  it.each(["https://evil.example", "//evil.example", "javascript:alert(1)", "/a\\b", "", 1, null, undefined])("refuse %j", (v) => {
    expect(safeAppPath(v)).toBeNull()
  })
})
