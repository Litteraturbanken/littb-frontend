import type {
  ReaderAlternateMedia,
  ReaderEtextPage,
  ReaderFacsimilePage,
  ReaderOcrOverlay,
  ReaderPage
} from "#shared/types/reader"
import type { ManagedAssetHtml } from "#shared/types/renderable-html"
import { readerAuthorContributionSuffix } from "#shared/utils/reader-author"
import { buildFacsimileSources, facsimileOcrUrl } from "#shared/utils/facsimile-source"
import { fetchManagedText } from "#shared/utils/managed-text"
import {
  maximumReaderOcrBytes,
  parseReaderOcrOverlay
} from "#shared/utils/reader-ocr"
import {
  maximumReaderEtextBytes,
  readerEtextDisplayHtml,
  readerEtextPagePath
} from "#shared/utils/reader-etext-html"
import { resolveReaderPartNavigation } from "#shared/utils/reader-part-navigation"
import { issueManagedReaderHtml } from "#shared/utils/renderable-html"

function contributorLabel(
  contributor: ReaderPage["contributors"][number]
): string {
  const suffix = readerAuthorContributionSuffix(contributor.author_type, contributor.role)
  return suffix ? `${contributor.full_name} (${suffix})` : contributor.full_name
}

function contributorText(contributors: ReaderPage["contributors"]): string {
  const labels = contributors.map(contributorLabel)
  if (labels.length === 1) return labels[0]!
  return `${labels.slice(0, -1).join(", ")} & ${labels.at(-1)}`
}

function alternateMediaTarget(
  page: ReaderPage,
  pageName: string,
  pageIndex: number
): ReaderAlternateMedia | null {
  if (!page.alternateMedia || !page.alternateMediaPageMap) return null
  const target = page.alternateMediaPageMap.find(candidate => candidate.page_name === pageName)
    ?? page.alternateMediaPageMap.find(candidate => candidate.page_index === pageIndex)
    ?? page.alternateMediaPageMap[0]
  return target
    ? { mediaType: page.alternateMedia.mediaType, pageName: target.page_name }
    : null
}

function sliderPercent(pageIndex: number, declaredPageCount: number | null): number {
  if (declaredPageCount === null || declaredPageCount <= 1) return 0
  return Math.min(100, Math.max(0, pageIndex / (declaredPageCount - 1) * 100))
}

// A page turn inside a loaded work needs only that page's content. Work
// metadata (page map, parts, titles, contributors) comes from the seed page.
function projectReaderPageNavigation<Page extends ReaderPage>(source: Page, pageName: string) {
  const position = source.pageMap.findIndex(page => page.page_name === pageName)
  const target = source.pageMap[position]
  if (!target) return null
  const knownNames = new Set(source.pageMap.map(page => page.page_name))
  return {
    target: target as Page["pageMap"][number],
    page: {
      ...resolveReaderPartNavigation(source.parts, target.page_index),
      alternateMedia: alternateMediaTarget(source, pageName, target.page_index),
      description:
        `${source.title} av ${contributorText(source.contributors)}, ` +
        `sida ${pageName} som ${source.mediaType}.`,
      endPageName: source.endPageName && knownNames.has(source.endPageName)
        ? source.endPageName
        : null,
      nextPageName: source.pageMap[position + source.pageStep]?.page_name ?? null,
      pageIndex: target.page_index,
      pageName,
      previousPageName: source.pageMap[position - source.pageStep]?.page_name ?? null,
      sliderPercent: sliderPercent(target.page_index, source.declaredPageCount),
      startPageName: source.startPageName && knownNames.has(source.startPageName)
        ? source.startPageName
        : null
    }
  }
}

export function projectFacsimileReaderPage(
  source: ReaderFacsimilePage,
  pageName: string,
  ocrOverlay: ReaderOcrOverlay | null
): ReaderFacsimilePage | null {
  const projection = projectReaderPageNavigation(source, pageName)
  if (!projection) return null
  const sizes = source.sources.map(({ size, width }) => ({ size, width }))
  return {
    ...source,
    ...projection.page,
    imageNumber: projection.target.image_number,
    ocrOverlay,
    sources: buildFacsimileSources(source.workId, projection.target.image_number, sizes)
  }
}

export function projectEtextReaderPage(
  source: ReaderEtextPage,
  pageName: string,
  html: ManagedAssetHtml<"reader-etext">
): ReaderEtextPage | null {
  const projection = projectReaderPageNavigation(source, pageName)
  return projection ? { ...source, ...projection.page, html } : null
}

export async function fetchEtextPageHtml(
  workId: string,
  pageIndex: number,
  signal: AbortSignal
): Promise<ManagedAssetHtml<"reader-etext">> {
  const path = readerEtextPagePath(workId, pageIndex)
  const fetcher: typeof fetch = (input, init) => fetch(input, { ...init, signal })
  const source = await fetchManagedText(`${path}?username=app`, {
    authorityOrigin: window.location.origin,
    allowedPaths: [path],
    allowedPathPrefixes: [],
    allowedContentTypes: ["text/html"],
    maximumBytes: maximumReaderEtextBytes
  }, fetcher)
  return issueManagedReaderHtml(readerEtextDisplayHtml(source))
}

export async function fetchFacsimileOcr(
  workId: string,
  pageIndex: number,
  signal: AbortSignal
): Promise<ReaderOcrOverlay | null> {
  const path = facsimileOcrUrl(workId, pageIndex)
  const fetcher: typeof fetch = (input, init) => fetch(input, { ...init, signal })
  try {
    const source = await fetchManagedText(path, {
      authorityOrigin: window.location.origin,
      allowedPaths: [path],
      allowedPathPrefixes: [],
      allowedContentTypes: ["text/html"],
      maximumBytes: maximumReaderOcrBytes
    }, fetcher)
    return parseReaderOcrOverlay(source)
  } catch (error) {
    if (signal.aborted) throw error
    return null
  }
}
