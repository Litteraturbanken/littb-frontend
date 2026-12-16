import { describe, expect, it } from "vitest"

import {
  authorPageRows,
  authorPaginationTotal,
  authorRequestLimit,
  canonicalLibraryResultPage
} from "../../app/lib/library/result-pagination"

describe("canonicalLibraryResultPage", () => {
  it.each([
    [1, 0, 1],
    [2, 0, 1],
    [100, 100, 1],
    [100, 101, 2],
    [2, 101, 2],
    [101, 100360, 101],
    [1004, 100360, 1004],
    [999999999, 100360, 1004],
    [175, 16661, 167]
  ])("normalizes requested page %d for %d hits to %d", (requested, hits, expected) => {
    expect(canonicalLibraryResultPage(requested, hits)).toBe(expected)
  })
})

describe("author paging", () => {
  it.each([
    [1, 150],
    [2, 200],
    [31, 3100],
    [100, 10_000],
    [101, 10_000]
  ])("requests the sorted prefix through page %d with limit %d", (page, limit) => {
    expect(authorRequestLimit(page)).toBe(limit)
  })

  it("keeps only the rows of the requested page", () => {
    const rows = Array.from({ length: 250 }, (_, index) => index)
    expect(authorPageRows(rows, 1)).toEqual(rows.slice(0, 100))
    expect(authorPageRows(rows.slice(0, 150), 1)).toHaveLength(100)
    expect(authorPageRows(rows, 3)).toEqual(rows.slice(200, 250))
    expect(authorPageRows(rows, 4)).toEqual([])
  })

  it("caps the pageable total at the endpoint's maximum prefix", () => {
    expect(authorPaginationTotal(3_051)).toBe(3_051)
    expect(authorPaginationTotal(10_001)).toBe(10_000)
    expect(authorPaginationTotal(-1)).toBe(0)
  })
})
