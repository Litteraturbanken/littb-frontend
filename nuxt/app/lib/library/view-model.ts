import { formatAuthorYears } from "#shared/utils/author-years"
import type { RouteLocationRaw } from "vue-router"

import {
  libraryAuthorTooltipText,
  usefulLibraryTooltipText
} from "../library-tooltip"
import {
  canonicalNuxtHref,
  isNuxtInternalHref,
  safeNativeHref
} from "../internal-navigation"
import { hasC0OrC1Control, hasLoneSurrogate } from "#shared/utils/text-safety"
import { validRouteSegment } from "#shared/utils/route-segment"
import { rawUrlParts } from "#shared/utils/url-safety"
import {
  assertNever,
  type LibraryAuthor,
  type LibrarySearchResponse
} from "."
import type { components } from "../api/generated/lbapi"

type AllItem = components["schemas"]["LibraryAllSearchResponse"]["items"][number]
type BrowseItem = components["schemas"]["LibraryBrowseItem"]
type DownloadItem = components["schemas"]["LibraryDownloadItem"]
type LatestItem = components["schemas"]["LibraryLatestItem"]
type LibraryAuthorIds = NonNullable<
  components["schemas"]["LibraryBrowseCountResponse"]["author_ids"]
>
type LibraryHighlightFragment = components["schemas"]["LibraryHighlightFragment"]

export type LibraryResult = {
  index: "etext" | "faksimil" | "pdf" | "etext-part" | "faksimil-part" | "author" | "presentations" | "sol" | "litteraturkartan" | "wordpress"
  sourceLabel: string
  primaryLabel: string
  primaryHref: string
  download: boolean
  yearLabel: string
  secondaryAuthor: string
  authorHref: string
  authorSurname: string
  authorGivenNames: string
  mobileYearLabel: string
  authorId: string
  authorPopularity: number
  authorBirth: number
  fullTitle: string
  authorContribution: "" | "(red.)" | "(ill.)"
  /** Shown as "(etext)" etc. when the page holds another edition of the same work. */
  mediaTypeLabel: "" | "etext" | "faksimil" | "pdf"
  highlights: LibraryHighlightFragment[]
}

export type DownloadResult = {
  fullAuthorName?: string
  title: string
  titleTooltip: string
  year: string
  surname: string
  authorTooltip: string
  roleSuffix: string
  titleHref: string
  titleTo: RouteLocationRaw
  authorHref: string
  downloadHref: string
  downloadFilename: string
  epub3Lookup?: { authorId: string, titlePath: string }
}

export type BrowseAction = {
  kind: components["schemas"]["LibraryAction"]["kind"]
  label: string
  href: string
  downloadFilename: string
}

type SourceExport = {
  lbworkid: string
  mediatype: components["schemas"]["LibrarySourceExport"]["media_type"]
  type: components["schemas"]["LibrarySourceExport"]["format"]
  size: number
}

export type BrowseResult = {
  key: string
  titlePath: string
  mainAuthorId: string
  title: string
  titleTooltip: string
  year: string
  surname: string
  authorTooltip: string
  roleSuffix: string
  titleHref: string
  authorHref: string
  actions: BrowseAction[]
  sourceExports: SourceExport[]
}

export type LatestResult = {
  key?: string | null
  titlePath?: string | null
  mainAuthorId?: string | null
  actions?: BrowseAction[] | null
  title: string
  titleTooltip: string
  titleId: string
  year: string
  surname: string
  authorTooltip: string
  roleSuffix: string
  titleHref: string
  authorHref: string
  imported: string
}

export type LibraryPageData =
  | { mode: "all", response: { paginationTotal?: number, data: LibraryResult[], hits: number, suggest: never[], failed: false } }
  | { mode: "authors", response: { paginationTotal?: number, data: LibraryResult[], hits: number, workCount: number, partCount: number, workAuthorIds: LibraryAuthorIds, partAuthorIds: LibraryAuthorIds, suggest: never[], failed: false } }
  | { mode: "works" | "parts", response: { paginationTotal?: number, data: BrowseResult[], hits: number, distinctHits: number, authorIds: LibraryAuthorIds, suggest: never[], failed: false } }
  | { mode: "latest", response: { paginationTotal?: number, groups: { imported: string, label: string, results: LatestResult[] }[], hits: number, distinctHits: number, suggest: never[], failed: false } }
  | { mode: "epub" | "pdf", response: { paginationTotal?: number, data: DownloadResult[], hits: number, distinctHits: number, suggest: never[], failed: false } }

function contribution(role: LibraryAuthor["role"]): "" | "(red.)" | "(ill.)" {
  return role === "editor" ? "(red.)" : role === "illustrator" ? "(ill.)" : ""
}

function roleSuffix(role: LibraryAuthor["role"]): string {
  const label = contribution(role)
  return label ? ` ${label}` : ""
}

function baseResult(
  index: LibraryResult["index"],
  highlights: LibraryHighlightFragment[] = []
): LibraryResult {
  return {
    index,
    sourceLabel: "",
    primaryLabel: "",
    primaryHref: "",
    download: false,
    yearLabel: "",
    secondaryAuthor: "",
    authorHref: "",
    authorSurname: "",
    authorGivenNames: "",
    mobileYearLabel: "",
    authorId: "",
    authorPopularity: 0,
    authorBirth: 0,
    fullTitle: "",
    authorContribution: "",
    mediaTypeLabel: "",
    highlights
  }
}

function authorHref(authorId: string): string {
  return `/f%C3%B6rfattare/${encodeURIComponent(authorId)}`
}

function knownYear(value: number | null): string {
  return typeof value === "number" && value > 0 ? String(value) : ""
}

function mapTextItem(item: Extract<AllItem, { kind: "text" }>): LibraryResult {
  return {
    ...baseResult(item.index, item.highlights),
    sourceLabel: item.source_label,
    primaryLabel: item.short_title ?? item.title,
    primaryHref: `${authorHref(item.reader_author_id)}/titlar/${encodeURIComponent(item.title_id)}/sida/${encodeURIComponent(item.page_name)}/${encodeURIComponent(item.media_type)}`,
    yearLabel: item.imprint_year ?? "",
    secondaryAuthor: item.main_author.full_name ?? "",
    authorHref: authorHref(item.main_author.author_id),
    fullTitle: item.title,
    authorContribution: contribution(item.main_author.role),
    mediaTypeLabel: item.media_type_ambiguous ? item.media_type : ""
  }
}

function mapPdfItem(item: Extract<AllItem, { kind: "pdf" }>): LibraryResult {
  const encodedWorkId = encodeURIComponent(item.work_id)
  return {
    ...baseResult("pdf", item.highlights),
    sourceLabel: item.source_label,
    primaryLabel: item.short_title ?? item.title,
    primaryHref: `/txt/${encodedWorkId}/${encodedWorkId}.pdf`,
    download: true,
    yearLabel: item.imprint_year ?? "",
    secondaryAuthor: item.main_author.full_name ?? "",
    authorHref: authorHref(item.main_author.author_id),
    fullTitle: item.title,
    authorContribution: contribution(item.main_author.role),
    mediaTypeLabel: item.media_type_ambiguous ? "pdf" : ""
  }
}

function mapAuthorItem(item: Extract<AllItem, { kind: "author" }>): LibraryResult {
  const [surname = "", ...givenNames] = item.name_for_index.split(",")
  // Labels keep free-text dates such as "ca 497 f. Kr."; older API responses
  // only carry the integer years.
  const birth = item.birth_label ?? knownYear(item.birth_year)
  const death = item.death_label ?? knownYear(item.death_year)
  const years = formatAuthorYears(birth, death)
  return {
    ...baseResult("author", item.highlights),
    sourceLabel: "Författare",
    primaryLabel: item.name_for_index,
    primaryHref: `${authorHref(item.author_id)}/`,
    yearLabel: years,
    authorSurname: surname.trim(),
    authorGivenNames: givenNames.join(",").trim(),
    mobileYearLabel: years ? `(${years})` : "",
    authorId: item.author_id,
    authorPopularity: item.popularity,
    authorBirth: item.birth_year ?? 0
  }
}

type ExternalItem = Extract<AllItem, {
  kind: "presentation" | "translator_lexicon" | "literature_map" | "wordpress"
}>

const externalIndex: Record<ExternalItem["kind"], LibraryResult["index"]> = {
  presentation: "presentations",
  translator_lexicon: "sol",
  literature_map: "litteraturkartan",
  wordpress: "wordpress"
}

function mapExternalItem(item: ExternalItem): LibraryResult {
  return {
    ...baseResult(externalIndex[item.kind], item.highlights),
    sourceLabel: item.source_label,
    primaryLabel: item.title,
    primaryHref: safeNativeHref(item.url) ?? "",
    secondaryAuthor: item.byline ?? ""
  }
}

function mapAllItem(item: AllItem): LibraryResult {
  switch (item.kind) {
    case "text":
      return mapTextItem(item)
    case "pdf":
      return mapPdfItem(item)
    case "author":
      return mapAuthorItem(item)
    case "presentation":
    case "translator_lexicon":
    case "literature_map":
    case "wordpress":
      return mapExternalItem(item)
    default:
      return assertNever(item)
  }
}

type DownloadMode = "epub" | "pdf"

type SafeLibraryRootHref = {
    decodedPath: string
    decodedQuery: string
    hasFragment: boolean
    href: string
}

function fullyDecodedHref(value: string): string | null {
  let decoded = value
  for (let depth = 0; depth < 5; depth += 1) {
    let next: string
    try {
      next = decodeURIComponent(decoded)
    } catch {
      return null
    }
    if (hasC0OrC1Control(next) || hasLoneSurrogate(next) || next.includes("\\")) return null
    if (next === decoded) return decoded
    decoded = next
  }
  return null
}

function decodedLibraryHrefParts(value: string): {
  decodedPath: string
  decodedQuery: string
  decodedFragment: string
  hasFragment: boolean
} | null {
  const { rawPath, rawQuery, rawFragment, hasQuery, hasFragment } = rawUrlParts(value)
  const decodedPath = fullyDecodedHref(rawPath)
  const decodedQueryValue = fullyDecodedHref(rawQuery)
  const decodedFragment = fullyDecodedHref(rawFragment)
  if (decodedPath === null || decodedQueryValue === null || decodedFragment === null) return null
  return {
    decodedPath,
    decodedQuery: hasQuery ? `?${decodedQueryValue}` : "",
    decodedFragment,
    hasFragment
  }
}

function safeLibraryRootHref(value: string): SafeLibraryRootHref | null {
  if (value.length > 2_000 || safeNativeHref(value) !== value || !value.startsWith("/")) return null
  const decoded = decodedLibraryHrefParts(value)
  if (!decoded) return null
  const { decodedPath, decodedQuery, decodedFragment, hasFragment } = decoded
  if (decodedPath === "/" && !decodedQuery
    && (decodedFragment === "external" || decodedFragment === "external-link")) return null
  if (decodedPath.split("/").some(segment => segment === "." || segment === "..")) return null
  return { decodedPath, decodedQuery, hasFragment, href: value }
}

function safeLibraryAuthorHref(value: string): string | null {
  const safe = safeLibraryRootHref(value)
  if (!safe || safe.decodedQuery || safe.hasFragment) return null
  return /^\/författare\/[^/]+\/?$/u.test(safe.decodedPath) ? safe.href : null
}

function safeLibraryTitleHref(value: string): string | null {
  const safe = safeLibraryRootHref(value)
  if (!safe || safe.hasFragment) return null
  if (safeLibraryDownloadHref(value, "pdf")) return safe.href
  const titleRoot = /^\/författare\/[^/]+\/titlar\/[^/]+\/?$/u
  const reader = /^\/författare\/[^/]+\/titlar\/[^/]+\/sida\/[^/]+\/(?:etext|faksimil)$/u
  const about = /^\/författare\/[^/]+\/titlar\/[^/]+\/(?:etext|faksimil|infopost|pdf)$/u
  if ((titleRoot.test(safe.decodedPath) || reader.test(safe.decodedPath)) && !safe.decodedQuery) {
    return safe.href
  }
  return about.test(safe.decodedPath) && safe.decodedQuery === "?om-boken" ? safe.href : null
}

function safeLibrarySourceWorkId(value: string): boolean {
  return validRouteSegment(value, 100) && !/[,-]/u.test(value)
}

function safeLibraryDownloadHref(value: string, mode: DownloadMode): string | null {
  const safe = safeLibraryRootHref(value)
  if (!safe || safe.decodedQuery) return null
  const pathMatches = mode === "epub"
    ? /^\/txt\/epub\/[^/]+\.epub$/u.test(safe.decodedPath)
    : /^\/export\/faksimil\/[^/]+\.pdf$/u.test(safe.decodedPath)
      || (!safe.decodedPath.startsWith("/txt/epub/")
        && /^\/txt\/[^/]+\/[^/]+\.pdf$/u.test(safe.decodedPath))
  return pathMatches ? safe.href : null
}

function safeBrowseDownloadHref(value: string): string | null {
  return safeLibraryDownloadHref(value, "epub") ?? safeLibraryDownloadHref(value, "pdf")
}

function safeBrowseSearchHref(value: string): string | null {
  const safe = safeLibraryRootHref(value)
  if (!safe || !isNuxtInternalHref(canonicalNuxtHref(safe.href))) return null
  return (safe.decodedPath === "/sok" || safe.decodedPath === "/sök") && safe.decodedQuery
    ? safe.href
    : null
}

function safeBrowseReaderHref(value: string, about: boolean): string | null {
  const safe = safeLibraryRootHref(value)
  if (!safe || !isNuxtInternalHref(canonicalNuxtHref(safe.href))) return null
  const readerPath = /^\/författare\/[^/]+\/titlar\/[^/]+\/sida\/[^/]+\/(?:etext|faksimil)$/u
  if (!readerPath.test(safe.decodedPath)) return null
  return safe.decodedQuery === (about ? "?om-boken" : "") ? safe.href : null
}

const browseActionHrefValidators: Record<
  BrowseItem["actions"][number]["kind"],
  (value: string) => string | null
> = {
  read: value => safeBrowseReaderHref(value, false),
  download: safeBrowseDownloadHref,
  search: safeBrowseSearchHref,
  about: value => safeBrowseReaderHref(value, true)
}

function safeBrowseActionHref(action: BrowseItem["actions"][number]): string | null {
  return browseActionHrefValidators[action.kind](action.url)
}

function mapDownloadItem(item: DownloadItem, mode: DownloadMode): DownloadResult {
  const surname = item.author.surname ?? item.author.full_name ?? ""
  return {
    title: item.title,
    titleTooltip: usefulLibraryTooltipText(item.full_title, item.title),
    year: item.year ?? "",
    surname,
    fullAuthorName: item.author.full_name || surname,
    authorTooltip: libraryAuthorTooltipText(item.author, surname),
    roleSuffix: roleSuffix(item.author.role),
    titleHref: safeLibraryTitleHref(item.title_url) ?? "",
    titleTo: {
      name: "författare-author-titlar-title-mediatype",
      params: {
        author: item.route_author_id,
        title: item.route_title_id,
        mediatype: item.route_media_type
      },
      query: { "om-boken": null }
    },
    authorHref: safeLibraryAuthorHref(item.author_url) ?? "",
    downloadHref: safeLibraryDownloadHref(item.download_url, mode) ?? "",
    downloadFilename: item.download_filename,
    ...(mode === "epub" ? {
      epub3Lookup: { authorId: item.route_author_id, titlePath: item.route_title_id }
    } : {})
  }
}

function mapBrowseItem(item: BrowseItem): BrowseResult {
  const surname = item.author.surname ?? item.author.full_name ?? ""
  return {
    key: item.key,
    titlePath: item.title_path,
    mainAuthorId: item.author.author_id,
    title: item.title,
    titleTooltip: usefulLibraryTooltipText(item.full_title, item.title),
    year: item.year ?? "",
    surname,
    authorTooltip: libraryAuthorTooltipText(item.author, surname),
    roleSuffix: roleSuffix(item.author.role),
    titleHref: safeLibraryTitleHref(item.title_url) ?? "",
    authorHref: safeLibraryAuthorHref(item.author_url) ?? "",
    actions: item.actions.map(action => ({
      kind: action.kind,
      label: action.label,
      href: safeBrowseActionHref(action) ?? "",
      downloadFilename: action.download_filename ?? ""
    })),
    sourceExports: item.source_exports
      .filter(source => safeLibrarySourceWorkId(source.work_id))
      .map(source => ({
        lbworkid: source.work_id,
        mediatype: source.media_type,
        type: source.format,
        size: source.size
      }))
  }
}

function mapLatestItem(item: LatestItem): LatestResult {
  const surname = item.author.surname ?? item.author.full_name ?? ""
  return {
    key: item.key ?? null,
    titlePath: item.title_path ?? null,
    mainAuthorId: item.author.author_id,
    actions: item.actions?.map(action => ({
      kind: action.kind,
      label: action.label,
      href: safeBrowseActionHref(action) ?? "",
      downloadFilename: action.download_filename ?? ""
    })) ?? null,
    title: item.title,
    titleTooltip: usefulLibraryTooltipText(item.full_title, item.title),
    titleId: item.route_title_id,
    year: item.year ?? "",
    surname,
    authorTooltip: libraryAuthorTooltipText(item.author, surname),
    roleSuffix: roleSuffix(item.author.role),
    titleHref: safeLibraryTitleHref(item.title_url) ?? "",
    authorHref: safeLibraryAuthorHref(item.author_url) ?? "",
    imported: item.imported_on
  }
}

const swedishMonths = [
  "januari", "februari", "mars", "april", "maj", "juni",
  "juli", "augusti", "september", "oktober", "november", "december"
] as const

function formatLibraryImportedDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return value
  const month = Number(match[2])
  const monthLabel = swedishMonths[month - 1]
  return monthLabel ? `${Number(match[3])} ${monthLabel} ${match[1]}` : value
}

export function formatLibrarySourceExportSize(size: number): string {
  if (size <= 0) return ""
  return size < 1_050_000
    ? `${Math.round(size / 1024)} KB`
    : `${(size / (1024 * 1024)).toFixed(2)}MB`
}

export function toLibrarySearchView(response: LibrarySearchResponse): LibraryPageData {
  switch (response.mode) {
    case "all":
      return { mode: response.mode, response: { paginationTotal: response.pagination?.total_items, data: response.items.map(mapAllItem), hits: response.total_hits, suggest: [], failed: false } }
    case "authors":
      return {
        mode: response.mode,
        response: {
          data: response.items.map(mapAllItem),
          hits: response.total_authors,
          workCount: response.total_works,
          partCount: response.total_parts,
          workAuthorIds: [],
          partAuthorIds: [],
          suggest: [],
          failed: false
        }
      }
    case "works":
      return { mode: response.mode, response: { paginationTotal: response.pagination?.total_items, data: response.items.map(mapBrowseItem), hits: response.total_hits, distinctHits: response.total_works, authorIds: [], suggest: [], failed: false } }
    case "parts":
      return { mode: response.mode, response: { paginationTotal: response.pagination?.total_items, data: response.items.map(mapBrowseItem), hits: response.total_parts, distinctHits: response.total_parts, authorIds: [], suggest: [], failed: false } }
    case "latest":
      return {
        mode: response.mode,
        response: {
          paginationTotal: response.pagination?.total_items,
          groups: response.groups.map(group => ({
            imported: group.imported_on,
            label: `${formatLibraryImportedDate(group.imported_on)}${group.source_count === null ? "" : ` (${group.source_count} verk)`}`,
            results: group.items.map(mapLatestItem)
          })),
          hits: response.total_hits,
          distinctHits: response.total_works,
          suggest: [],
          failed: false
        }
      }
    case "epub":
    case "pdf":
      return { mode: response.mode, response: { paginationTotal: response.pagination?.total_items, data: response.items.map(item => mapDownloadItem(item, response.mode)), hits: response.total_hits, distinctHits: response.total_works, suggest: [], failed: false } }
    default:
      return assertNever(response)
  }
}
