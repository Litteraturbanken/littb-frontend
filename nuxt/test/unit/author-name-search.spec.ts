import { describe, expect, it } from "vitest"
import { authorNameMatchesQuery } from "../../app/lib/author-name-search"

// The folding cases mirror lb-backend's test_lbapi/v2/test_name_folding.py.
describe("authorNameMatchesQuery", () => {
  it("matches indexed names regardless of word order", () => {
    expect(authorNameMatchesQuery("Strindberg, August", "August Strindberg")).toBe(true)
    expect(authorNameMatchesQuery("Strindberg, August", "strindberg, august")).toBe(true)
    expect(authorNameMatchesQuery("Strindberg, August", "  strind  aug ")).toBe(true)
  })

  it("requires every word to match", () => {
    expect(authorNameMatchesQuery("Blanche, August", "August Strindberg")).toBe(false)
  })

  it.each([
    ["Brontë, Charlotte", "charlotte bronte"],
    ["Balzac, Honoré de", "honore"],
    ["Bjørnson, Bjørnstjerne", "bjørnson"],
    ["Bjørnson, Bjørnstjerne", "björnson"],
    ["Bjørnson, Bjørnstjerne", "bjornson"],
    ["Bjørn, Ægir", "ägir"],
    ["Bjørn, Ægir", "aegir"],
    ["Södergran, Edith", "SÖDERGRAN"],
    ["Ekelöf, Gunnar", "ekelöf".normalize("NFD")],
    ["Holberg, Ludvig ß", "ss"],
    ["Büchner, Georg", "buchner"],
    ["Büchner, Georg", "Büchner"],
    ["Kreüger, Erik", "kreuger"],
    ["Liedtke, Klaus-Jürgen", "jurgen"],
    ["Bjartmarsdóttir, Guðrun", "gudrun bjartmarsdottir"],
    ["Bjartmarsdóttir, Guðrun", "gudhrun"],
    ["Bjartmarsdóttir, Guðrun", "Guðrun"],
    ["Albertsdóttir, Sigríður", "sigridur"],
    ["Dagsdóttir, Úlfhildur", "ulfhildur"],
    ["Þórðarson, Þórbergur", "thorbergur thordarson"],
    ["Þórðarson, Þórbergur", "þórbergur"]
  ])("folds %s for %s", (name, query) => {
    expect(authorNameMatchesQuery(name, query)).toBe(true)
  })

  it.each([
    ["Södergran, Edith", "sodergran"],
    ["Lagerlöf, Selma", "lagerlof"],
    ["Almqvist, Carl Jonas Love", "älmqvist"],
    ["Atterbom, Per Daniel Amadeus", "åtterbom"],
    ["Bjarne, Anna", "bjärne"]
  ])("keeps å, ä and ö distinct: %s does not match %s", (name, query) => {
    expect(authorNameMatchesQuery(name, query)).toBe(false)
  })

  it("matches everything for an empty query", () => {
    expect(authorNameMatchesQuery("Strindberg, August", "   ")).toBe(true)
  })
})
