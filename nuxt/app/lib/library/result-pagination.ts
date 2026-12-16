const libraryPageSize = 100

// The authors endpoint returns a prefix of the sorted list (150 to 10 000 rows), not a page.
const authorMinimumLimit = 150
const authorMaximumLimit = 10_000

export function canonicalLibraryResultPage(requestedPage: number, totalHits: number): number {
  const pageCount = Math.max(
    1,
    Math.ceil(Math.max(0, totalHits) / libraryPageSize)
  )
  return Math.max(1, Math.min(requestedPage, pageCount))
}

/** The prefix length that covers every row of the requested author page. */
export function authorRequestLimit(page: number): number {
  return Math.min(authorMaximumLimit, Math.max(authorMinimumLimit, page * libraryPageSize))
}

/** Keep only the rows of one author page from the fetched prefix. */
export function authorPageRows<Row>(rows: readonly Row[], page: number): Row[] {
  const start = (page - 1) * libraryPageSize
  return rows.slice(start, start + libraryPageSize)
}

/** Authors beyond the endpoint's maximum prefix cannot be paged to. */
export function authorPaginationTotal(totalAuthors: number): number {
  return Math.min(authorMaximumLimit, Math.max(0, totalAuthors))
}
