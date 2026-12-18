<script setup lang="ts">
import { readerDocumentTitle } from "~/lib/reader-document-title"
import {
  readerOpenGraphAuthor,
  readerOpenGraphDescription,
  readerOpenGraphExcerpt,
  readerOpenGraphMeta,
  readerOpenGraphOrigin,
  readerOpenGraphTitle
} from "~/lib/reader-open-graph"
import type {
  ReaderEtextPage,
  ReaderFacsimilePage,
  ReaderFacsimileSize,
  ReaderPage
} from "#shared/types/reader"
import type { ManagedAssetHtml, ManagedStyleText } from "#shared/types/renderable-html"
import type { ReaderSourceInfo } from "#shared/types/reader-source-info"
import type { ReaderMissingPageData, ReaderPageData } from "#shared/types/reader-data"
import { adjacentFacsimileSize } from "#shared/utils/facsimile-source"
import { formatSwedishCount } from "#shared/utils/format-count"
import {
  emptyRenderableHtml
} from "#shared/utils/renderable-html"
import { readerManifestPartAuthorLabel } from "#shared/utils/reader-author"
import { readerSliderGeometryStyles } from "#shared/utils/reader-slider"
import nyaVagarLogo from "~/assets/img/lb_logga_nyavagar_2.2021.svg"
import { useElementLayoutHeight } from "~/composables/useElementLayoutHeight"
import { useLbApiClient } from "~/composables/useLbApiClient"
import type { components } from "~/lib/api/generated/lbapi"
import { isSnapshotUnavailable } from "~/lib/api/snapshot"
import { isTextSearchSnapshot } from "~/lib/text-search"
import { usefulLibraryTooltipText } from "~/lib/library-tooltip"
import {
  markReaderSearchEtextHtml,
  markReaderSearchOcrHtml
} from "~/lib/search-hit-highlight"
import { toBoundedDeveloperValue } from "~/lib/quick-search-developer"
import {
  fetchEtextPageHtml,
  fetchFacsimileOcr,
  projectEtextReaderPage,
  projectFacsimileReaderPage
} from "~/lib/reader-direct-page"
import {
  adjacentReaderPageName,
  horizontalScrollEdge,
  keyboardNavigationAction,
  type KeyboardNavigationAction,
  type KeyboardNavigationDirection
} from "~/lib/reader-keyboard-navigation"
import { readerTitleTooltipDirective } from "~/lib/reader-title-tooltip"
import {
  decodedWorkSearchQueryKey,
  readerSearchNeutralFullPath,
  nextWorkSearchOptions,
  rememberWorkSearchSnapshot,
  restoredWorkSearchSnapshot,
  replaceWorkSearchQuerySegments,
  workSearchHitAt,
  isWorkSearchHit,
  workSearchPositionMatchesHitPage,
  workSearchSnapshotIdentity,
  workSearchWordPosition,
  type WorkSearchOption
} from "~/lib/reader/work-search"
import { recoverWorkSearchHit } from "~/lib/reader/recover-search"
import { isExactWorkSearchHit, readerTargetUnavailableMessage } from "~/lib/reader-target"
import {
  copyProductionValue,
  isProductionShortcutGuarded,
  urnResolverUrl
} from "~/lib/production-shortcuts"
import {
  parseTextSearchReturnHref,
  rawTextSearchReturnQuery
} from "~/lib/text-search-navigation"
import {
  readerAuthorHref,
  readerContentsHref,
  readerContentsIsOpen,
  readerContentsNeutralFullPath,
  readerDialogNeutralFullPath,
  readerFullPathWithFragment,
  readerFullPathWithQueryValue,
  readerMediaFullPath,
  readerPartAuthorKey,
  readerPageFullPath,
  readerSourceInfoHref,
  readerSourceInfoIsOpen,
  readerSourceInfoNeutralFullPath
} from "~/lib/reader-routes"

definePageMeta({
  layout: "reader",
  key: route => [route.params.author, route.params.title, route.params.mediatype].join(":"),
  validate: route => {
    const values = [
      route.params.author,
      route.params.title,
      route.params.page,
      route.params.mediatype
    ]
    return values.every(value => typeof value === "string" && value.length > 0) &&
      (route.params.mediatype === "etext" || route.params.mediatype === "faksimil")
  }
})

const sidebarMounted = ref(false)
onMounted(() => { sidebarMounted.value = true })

const route = useRoute()
const router = useRouter()
const vReaderTitleTooltip = readerTitleTooltipDirective
const nuxtApp = useNuxtApp()
const runtimeClient = useLbApiClient()
const requestUrl = useRequestURL()
const initialRawFullPath = useState(
  `reader-initial-raw-full-path:${route.path}`,
  () => `${requestUrl.pathname}${requestUrl.search}${requestUrl.hash}`
)
const rawFullPath = ref(
  import.meta.client && !nuxtApp.isHydrating
    ? `${window.location.pathname}${window.location.search}${window.location.hash}`
    : initialRawFullPath.value
)
function beforeFragment(fullPath: string): string {
  const fragmentIndex = fullPath.indexOf("#")
  return fragmentIndex < 0 ? fullPath : fullPath.slice(0, fragmentIndex)
}

function readerFocusFullPath(fullPath: string, enabled: boolean): string {
  const fragmentIndex = fullPath.indexOf("#")
  const fragment = fragmentIndex < 0 ? "" : fullPath.slice(fragmentIndex)
  const beforeHash = fragmentIndex < 0 ? fullPath : fullPath.slice(0, fragmentIndex)
  const queryIndex = beforeHash.indexOf("?")
  const path = queryIndex < 0 ? beforeHash : beforeHash.slice(0, queryIndex)
  const segments = queryIndex < 0 || queryIndex === beforeHash.length - 1
    ? []
    : beforeHash.slice(queryIndex + 1).split("&")
  const preserved = segments.filter(segment => {
    const separator = segment.indexOf("=")
    const rawKey = separator < 0 ? segment : segment.slice(0, separator)
    try {
      return decodeURIComponent(rawKey.replace(/\+/g, " ")) !== "fokus"
    } catch {
      return true
    }
  })
  if (enabled) preserved.push("fokus")
  return `${path}${preserved.length ? `?${preserved.join("&")}` : ""}${fragment}`
}

function browserFullPath(): string {
  return `${window.location.pathname}${window.location.search}${window.location.hash}`
}

function navigateRawFullPath(
  fullPath: string,
  replace: boolean,
  previousFullPath = browserFullPath(),
  entryState: Record<string, unknown> = {}
): Promise<void> {
  if (!import.meta.client) {
    return (replace ? router.replace(fullPath) : router.push(fullPath))
      .then(() => undefined)
  }

  return new Promise<void>((resolve, reject) => {
    const removeAfterEach = router.afterEach((_to, _from, failure) => {
      removeAfterEach()
      if (failure) reject(failure)
      else resolve()
    })
    try {
      const currentState = window.history.state ?? {}
      let state
      if (replace) {
        state = {
          ...currentState,
          ...entryState,
          current: fullPath,
          replaced: true
        }
        window.history.replaceState(state, "", fullPath)
      } else {
        window.history.replaceState(
          {
            ...currentState,
            current: previousFullPath,
            forward: fullPath
          },
          "",
          previousFullPath
        )
        state = {
          ...entryState,
          back: previousFullPath,
          current: fullPath,
          forward: null,
          position: typeof currentState.position === "number"
            ? currentState.position + 1
            : window.history.length,
          replaced: false,
          scroll: null
        }
        window.history.pushState(state, "", fullPath)
      }
      window.dispatchEvent(new PopStateEvent("popstate", { state }))
    } catch (error) {
      removeAfterEach()
      reject(error)
    }
  })
}

watch(() => route.fullPath, (nextRouteFullPath, previousRouteFullPath) => {
  if (!import.meta.client) {
    rawFullPath.value = nextRouteFullPath
    return
  }
  const nextBrowserFullPath = browserFullPath()
  rawFullPath.value = previousRouteFullPath !== undefined &&
    beforeFragment(previousRouteFullPath) === beforeFragment(nextRouteFullPath)
    ? readerFullPathWithFragment(rawFullPath.value, nextBrowserFullPath)
    : nextBrowserFullPath
}, { flush: "sync" })

const dialogNeutralIdentity = computed(
  () => readerDialogNeutralFullPath(rawFullPath.value)
)
const contentsNeutralFullPath = computed(
  () => readerContentsNeutralFullPath(rawFullPath.value)
)
const contentsRequested = computed(() => readerContentsIsOpen(route.query.innehall))
const contentsHref = computed(() => readerContentsHref(rawFullPath.value))
const sourceInfoRequested = computed(
  () => readerSourceInfoIsOpen(route.query["om-boken"])
)
const sourceInfoHref = computed(() => readerSourceInfoHref(rawFullPath.value))
const sourceInfoNeutralFullPath = computed(
  () => readerSourceInfoNeutralFullPath(rawFullPath.value)
)

type WorkSearchHit = components["schemas"]["WorkSearchHit"]
type WorkSearchHitsResponse = components["schemas"]["WorkSearchHitsResponse"]
type SimilarWork = components["schemas"]["SimilarWork"]

type CanonicalSearchState = Readonly<{
  query: string
  hit: number
  snapshot: string | null
  wordForms: boolean
  includeOlderSpellings: boolean
  prefix: boolean
  suffix: boolean
}>

const canonicalSearchKeys = [
  "q",
  "hit",
  "snapshot",
  "lemma",
  "ej_modern",
  "prefix",
  "suffix"
] as const
const legacySearchMarkerKeys = [
  "traff",
  "traffslut",
  "hit_index",
  "s_query",
  "s_lbworkid",
  "s_mediatype",
  "s_word_form_only",
  "s_include_modernized",
  "s_prefix",
  "s_suffix"
] as const
const maximumHitOffset = 1_000_000
const maximumNavigableHit = maximumHitOffset + 1

function canonicalQueryValuesAreScalar(): boolean {
  return canonicalSearchKeys.every(key => {
    const value = route.query[key]
    return value === undefined || typeof value === "string"
  })
}

function canonicalSearchFlagsAreValid(): boolean {
  return ["lemma", "ej_modern", "prefix", "suffix"].every(key => {
    const value = route.query[key]
    return value === undefined || value === "1"
  })
}

function canonicalHitIndex(value: string): number | null {
  if (!/^(?:0|[1-9]\d*)$/.test(value)) return null
  const hit = Number(value)
  if (!Number.isSafeInteger(hit) || hit < 0) return null
  return Math.max(hit - 1, 0) <= maximumHitOffset ? hit : null
}

// Production writes its search options as bare flags (?s_word_form_only); its
// text search links spell them out (=true, or =false to turn one off).
function productionSearchFlag(key: string, fallback: boolean): boolean | null {
  const value = route.query[key]
  if (value === undefined) return fallback
  if (value === null || value === "true") return true
  return value === "false" ? false : null
}

function parseProductionSearchState(): CanonicalSearchState | null {
  if (!reader.value || !selectedHitRouteMatchesReader(reader.value)) return null
  const query = route.query.s_query
  // Production leaves hit_index out when a search has no hits.
  const rawHit = route.query.hit_index === undefined ? "0" : route.query.hit_index
  const wordFormOnly = productionSearchFlag("s_word_form_only", false)
  const includeOlderSpellings = productionSearchFlag("s_include_modernized", true)
  const prefix = productionSearchFlag("s_prefix", false)
  const suffix = productionSearchFlag("s_suffix", false)
  if (typeof query !== "string" || typeof rawHit !== "string" || wordFormOnly === null ||
    includeOlderSpellings === null || prefix === null || suffix === null) return null
  if (query.trim().length < 1 || query.length > 200) return null
  const snapshot = route.query.snapshot ?? null
  if (snapshot !== null && !isTextSearchSnapshot(snapshot)) return null
  const hit = canonicalHitIndex(rawHit)
  if (hit === null) return null
  return Object.freeze({
    query, hit, snapshot, wordForms: !wordFormOnly, includeOlderSpellings, prefix, suffix
  })
}

function parseCanonicalSearchState(): CanonicalSearchState | null {
  // Production's s_query/s_* address is the reader's own format. The short
  // q/hit/snapshot address earlier Stage builds wrote is still read, and is
  // rewritten to the production format once its hit has loaded.
  if (route.query.q === undefined && route.query.hit === undefined) return parseProductionSearchState()
  if (!canonicalQueryValuesAreScalar() || !canonicalSearchFlagsAreValid()) return null

  const rawQuery = route.query.q
  const rawHit = route.query.hit
  if (typeof rawQuery !== "string" || typeof rawHit !== "string") return null

  const query = rawQuery
  if (query.trim().length < 1 || query.length > 200) return null
  const snapshot = route.query.snapshot ?? null
  if (snapshot !== null && !isTextSearchSnapshot(snapshot)) return null
  const hit = canonicalHitIndex(rawHit)
  if (hit === null) return null

  return Object.freeze({
    query,
    hit,
    snapshot,
    wordForms: route.query.lemma === "1",
    includeOlderSpellings: route.query.ej_modern !== "1",
    prefix: route.query.prefix === "1",
    suffix: route.query.suffix === "1"
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function isSafeInteger(value: unknown, minimum = 0): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= minimum
}

function isExpectedHitItem(
  item: unknown,
  position: number,
  offset: number,
  totalHits: number,
  workId: string,
  mediaType: "etext" | "faksimil",
  pageMap: ReaderPage["pageMap"]
): item is WorkSearchHit {
  return isWorkSearchHit(item, workId, mediaType)
    && item.index === offset + position
    && item.index < totalHits
    && (!isExactWorkSearchHit(item) || pageMap.some(page =>
      page.page_name === item.page_name && page.page_index === item.page_index
    ))
}

function isExpectedHitResponse(
  value: unknown,
  state: CanonicalSearchState,
  offset: number,
  workId: string,
  mediaType: "etext" | "faksimil",
  pageMap: ReaderPage["pageMap"],
  expectedHitIndex: number,
  limit = 3
): value is WorkSearchHitsResponse {
  if (!isRecord(value) || !Array.isArray(value.items)) return false
  const metadataMatches = value.query === state.query
    && isTextSearchSnapshot(value.snapshot)
    && (state.snapshot === null || value.snapshot === state.snapshot)
    && value.media_type === mediaType
    && value.offset === offset
    && value.limit === limit
  if (!metadataMatches || !isSafeInteger(value.total_hits) || value.total_hits < 0 ||
    value.items.length > limit) return false
  const totalHits = value.total_hits
  const itemsAreExpected = value.items.every((item, position) => isExpectedHitItem(
    item,
    position,
    offset,
    totalHits,
    workId,
    mediaType,
    pageMap
  ))
  const requestedHitIsPresent = expectedHitIndex >= totalHits ||
    value.items.some(item => isRecord(item) && item.index === expectedHitIndex)
  return itemsAreExpected && requestedHitIsPresent
}

function routeParam(name: "author" | "title" | "page" | "mediatype"): string {
  const value = route.params[name]
  if (typeof value !== "string" || !value) {
    throw createError({ statusCode: 404, statusMessage: "Reader page not found" })
  }
  return value
}

const authorParam = computed(() => routeParam("author"))
const titleParam = computed(() => routeParam("title"))
const pageParam = computed(() => routeParam("page"))
const mediaTypeParam = computed(() => routeParam("mediatype"))
function readerRouteOwnerIdentity(params: Record<string, unknown>): string | null {
  const values = [params.author, params.title, params.mediatype]
  return values.every(value => typeof value === "string" && value.length > 0)
    ? JSON.stringify(values)
    : null
}
const explicitOcrRequested = computed(() => route.query.ocr !== undefined)
const readerRequestIdentity = computed(() => JSON.stringify([
  authorParam.value,
  titleParam.value,
  pageParam.value,
  mediaTypeParam.value
]))
const readerFetchIdentity = ref(readerRequestIdentity.value)
let readerFetchDebounce: ReturnType<typeof setTimeout> | null = null
const requestFetch = useRequestFetch()

type CurrentReaderPage =
  | { status: "success", identity: string, reader: ReaderPageData }
  | { status: "missing-page", identity: string, reader: ReaderMissingPageData }
  | { status: "error", identity: string }

const { data, error, refresh: refreshReader, status: readerFetchStatus } = await useAsyncData<CurrentReaderPage>(
  computed(() => `reader:${readerFetchIdentity.value}`),
  async () => {
    const identity = readerFetchIdentity.value
    const requestParts = JSON.parse(identity) as [string, string, string, string]
    const readerApiUrl = requestParts.map(encodeURIComponent).join("/")
    try {
      const currentReader = await requestFetch<ReaderPageData>(`/nuxt-api/reader/${readerApiUrl}`, {
        retry: 0
      })
      return { status: "success" as const, identity, reader: currentReader }
    } catch (requestError) {
      if (isRecord(requestError) && requestError.statusCode === 404) {
        const result = requestError.data as ReaderMissingPageData | undefined
        if (result?.missingPage && result.pageName === requestParts[2]) {
          return { status: "missing-page" as const, identity, reader: result }
        }
      }
      if (import.meta.server) throw requestError
      return { status: "error" as const, identity }
    }
  },
  { lazy: true, watch: [readerFetchIdentity] }
)

if (import.meta.server) {
  if (error.value) {
    throw createError({
      statusCode: error.value.statusCode ?? 500,
      statusMessage: error.value.statusMessage ?? "Reader page unavailable"
    })
  }
  if (!data.value || data.value.status === "error") {
    throw createError({ statusCode: 502, statusMessage: "Reader page unavailable" })
  }
  if (data.value.status === "missing-page") setResponseStatus(404)
}

const sourceInfoRequestIdentity = computed(() => JSON.stringify([
  authorParam.value,
  titleParam.value,
  mediaTypeParam.value
]))
// The initial reader response owns all work metadata. Opening the modal never
// starts a second work lookup, and page changes retain metadata for this work.
const sourceInfoState = shallowRef<{
  identity: string
  sourceInfo: ReaderSourceInfo | null
  similarWorks: SimilarWork[]
} | null>(null)
watch(data, current => {
  if (!current || current.status === "error") return
  const [author, title, , media] = JSON.parse(current.identity) as string[]
  sourceInfoState.value = {
    identity: JSON.stringify([author, title, media]),
    sourceInfo: current.reader.sourceInfo,
    similarWorks: current.reader.similarWorks
  }
}, { immediate: true })
const sourceInfo = computed(() => sourceInfoState.value?.identity === sourceInfoRequestIdentity.value
  ? sourceInfoState.value.sourceInfo : null)
const similarWorks = computed(() => sourceInfoState.value?.identity === sourceInfoRequestIdentity.value
  ? sourceInfoState.value.similarWorks : [])
const sourceInfoFailed = computed(() => sourceInfoState.value?.identity === sourceInfoRequestIdentity.value
  && sourceInfoState.value.sourceInfo === null && readerFetchStatus.value !== "pending")
const sourceInfoLoading = computed(() => sourceInfoRequested.value && !sourceInfo.value && !sourceInfoFailed.value)
watch(sourceInfoRequested, open => {
  if (open && import.meta.client && !nuxtApp.isHydrating && sourceInfoFailed.value) {
    void refreshReader()
  }
})

const currentReader = computed(() => {
  const current = data.value
  return current?.status === "success" && current.identity === readerRequestIdentity.value
    ? current.reader
    : null
})
const missingReader = computed(() => {
  const current = data.value
  return current?.status === "missing-page" && current.identity === readerRequestIdentity.value
    ? current.reader
    : null
})
const retainedReader = shallowRef<ReaderPage | null>(currentReader.value)
const retainedReaderOwner = shallowRef(currentReader.value
  ? sourceInfoRequestIdentity.value
  : null)
watch(data, current => {
  if (current?.status === "success" && current.identity === readerRequestIdentity.value) {
    retainedReader.value = current.reader
    retainedReaderOwner.value = sourceInfoRequestIdentity.value
  } else if (current?.status === "error" && current.identity === readerRequestIdentity.value) {
    retainedReader.value = null
    retainedReaderOwner.value = null
  }
}, { immediate: true })
watch(readerRequestIdentity, identity => {
  if (!import.meta.client) {
    readerFetchIdentity.value = identity
    return
  }
  if (readerFetchDebounce) {
    clearTimeout(readerFetchDebounce)
    readerFetchDebounce = null
  }
  // Pages of the loaded work are projected from its retained metadata and
  // load only their own content (scan, OCR or etext fragment) directly.
  if (isKnownRetainedPage(pageParam.value)) return
  readerFetchDebounce = setTimeout(() => {
    readerFetchDebounce = null
    if (identity === readerRequestIdentity.value) readerFetchIdentity.value = identity
  }, 200)
}, { flush: "sync" })
onBeforeUnmount(() => {
  if (readerFetchDebounce) clearTimeout(readerFetchDebounce)
})
function isKnownRetainedPage(pageName: string): boolean {
  const retained = retainedReader.value
  return retained?.mediaType === mediaTypeParam.value
    && retainedReaderOwner.value === sourceInfoRequestIdentity.value
    && retained.pageMap.some(page => page.page_name === pageName)
}
function facsimileOcrIdentity(reader: ReaderFacsimilePage, pageIndex: number): string {
  return `${reader.workId}:${pageIndex}`
}
const initialFacsimileReader = retainedReader.value?.mediaType === "faksimil"
  ? retainedReader.value
  : null
const facsimileOcrCache = shallowRef(new Map<string, ReaderFacsimilePage["ocrOverlay"]>(
  initialFacsimileReader
    ? [[
        facsimileOcrIdentity(initialFacsimileReader, initialFacsimileReader.pageIndex),
        initialFacsimileReader.ocrOverlay
      ]]
    : []
))
watch(data, current => {
  if (current?.status !== "success" || current.reader.mediaType !== "faksimil") return
  const currentFacsimile = current.reader
  facsimileOcrCache.value = new Map(facsimileOcrCache.value).set(
    facsimileOcrIdentity(currentFacsimile, currentFacsimile.pageIndex),
    currentFacsimile.ocrOverlay
  )
}, { immediate: true })
const facsimileSeed = computed(() => (
  retainedReader.value?.mediaType === "faksimil"
  && retainedReaderOwner.value === sourceInfoRequestIdentity.value
    ? retainedReader.value
    : null
))
const facsimileTarget = computed(() => facsimileSeed.value?.pageMap.find(
  page => page.page_name === pageParam.value
) ?? null)
const projectedFacsimileReader = computed(() => {
  const seed = facsimileSeed.value
  const target = facsimileTarget.value
  if (!seed || !target) return null
  const overlay = facsimileOcrCache.value.get(
    facsimileOcrIdentity(seed, target.page_index)
  ) ?? null
  return projectFacsimileReaderPage(seed, target.page_name, overlay)
})
let facsimileOcrController: AbortController | null = null
watch(
  () => {
    const seed = facsimileSeed.value
    const target = facsimileTarget.value
    return seed && target ? facsimileOcrIdentity(seed, target.page_index) : null
  },
  async (identity, _previousIdentity, onCleanup) => {
    facsimileOcrController?.abort()
    facsimileOcrController = null
    const seed = facsimileSeed.value
    const target = facsimileTarget.value
    if (!import.meta.client || !identity || !seed || !target
      || facsimileOcrCache.value.has(identity)) return
    if (!seed.searchable) {
      facsimileOcrCache.value = new Map(facsimileOcrCache.value).set(identity, null)
      return
    }
    const controller = new AbortController()
    facsimileOcrController = controller
    onCleanup(() => controller.abort())
    try {
      const overlay = await fetchFacsimileOcr(seed.workId, target.page_index, controller.signal)
      if (controller.signal.aborted) return
      facsimileOcrCache.value = new Map(facsimileOcrCache.value).set(identity, overlay)
    } catch {
      // Superseded page turns intentionally abort obsolete OCR requests.
    } finally {
      if (facsimileOcrController === controller) facsimileOcrController = null
    }
  },
  { immediate: true }
)
onBeforeUnmount(() => facsimileOcrController?.abort())
function etextHtmlIdentity(reader: ReaderEtextPage, pageIndex: number): string {
  return `${reader.workId}:${pageIndex}`
}
const etextHtmlCache = shallowRef(new Map<string, ReaderEtextPage["html"]>())
watch(data, current => {
  if (current?.status !== "success" || current.reader.mediaType !== "etext") return
  const currentEtext = current.reader
  etextHtmlCache.value = new Map(etextHtmlCache.value).set(
    etextHtmlIdentity(currentEtext, currentEtext.pageIndex),
    currentEtext.html
  )
}, { immediate: true })
const etextSeed = computed(() => (
  retainedReader.value?.mediaType === "etext"
  && retainedReaderOwner.value === sourceInfoRequestIdentity.value
    ? retainedReader.value
    : null
))
const etextTarget = computed(() => etextSeed.value?.pageMap.find(
  page => page.page_name === pageParam.value
) ?? null)
const projectedEtextReader = computed(() => {
  const seed = etextSeed.value
  const target = etextTarget.value
  if (!seed || !target) return null
  const html = etextHtmlCache.value.get(etextHtmlIdentity(seed, target.page_index))
  return html === undefined ? null : projectEtextReaderPage(seed, target.page_name, html)
})
let etextHtmlController: AbortController | null = null
watch(
  () => {
    const seed = etextSeed.value
    const target = etextTarget.value
    return seed && target ? etextHtmlIdentity(seed, target.page_index) : null
  },
  async (identity, _previousIdentity, onCleanup) => {
    etextHtmlController?.abort()
    etextHtmlController = null
    const seed = etextSeed.value
    const target = etextTarget.value
    if (!import.meta.client || !identity || !seed || !target
      || etextHtmlCache.value.has(identity)) return
    const controller = new AbortController()
    etextHtmlController = controller
    onCleanup(() => controller.abort())
    try {
      const html = await fetchEtextPageHtml(seed.workId, target.page_index, controller.signal)
      if (controller.signal.aborted) return
      etextHtmlCache.value = new Map(etextHtmlCache.value).set(identity, html)
    } catch {
      if (controller.signal.aborted) return
      // Let the Reader API validate and report pages the content host cannot serve.
      readerFetchIdentity.value = readerRequestIdentity.value
    } finally {
      if (etextHtmlController === controller) etextHtmlController = null
    }
  },
  { immediate: true }
)
onBeforeUnmount(() => etextHtmlController?.abort())
// While a projected page's content loads, keep showing the page that was on
// screen. retainedReader is the last Reader API page (often the first page
// opened), so falling back to it would flash that page between two others.
const lastProjectedEtextReader = shallowRef<{ owner: string, reader: ReaderEtextPage } | null>(null)
watch(projectedEtextReader, projected => {
  if (projected) {
    lastProjectedEtextReader.value = { owner: sourceInfoRequestIdentity.value, reader: projected }
  }
}, { immediate: true })
watch(data, current => {
  if (current?.status === "success" && current.identity === readerRequestIdentity.value) {
    lastProjectedEtextReader.value = null
  }
})
const readerPage = computed(() => {
  const lastProjected = lastProjectedEtextReader.value
  const retained = lastProjected?.owner === sourceInfoRequestIdentity.value
    ? lastProjected.reader
    : retainedReader.value
  return projectedFacsimileReader.value ?? projectedEtextReader.value ?? currentReader.value ?? (
    !missingReader.value
      && retainedReaderOwner.value === sourceInfoRequestIdentity.value
      && retained?.pageNames.includes(pageParam.value)
      ? retained
      : null
  )
})
const reader = computed(() => missingReader.value ?? readerPage.value)
const quickSearchReaderContext = computed(() => {
  const current = readerPage.value
  if (!current) return null
  const info = current.mediaType === "etext"
    ? Object.fromEntries(Object.entries(current).filter(([key]) => key !== "html"))
    : Object.fromEntries(Object.entries(current).filter(([key]) => key !== "ocrOverlay"))
  return {
    kind: "reader" as const,
    workId: current.workId,
    editorWorkId: current.editorWorkId,
    pageIndex: current.pageIndex,
    mediaType: current.mediaType,
    info: toBoundedDeveloperValue(info)
  }
})
useQuickSearchContextPublisher(quickSearchReaderContext)
const readerLoadStatus = computed(() => {
  if (projectedFacsimileReader.value || projectedEtextReader.value) return "success" as const
  const current = data.value
  return current?.identity === readerRequestIdentity.value ? current.status : null
})
watch(() => [
  rawFullPath.value,
  route.fullPath,
  readerLoadStatus.value,
  reader.value?.pageName
] as const,
  ([_rawFullPath, routeFullPath, status, readerPageName], _previousState, onCleanup) => {
    if (
      !import.meta.client
      || !status
      || (status === "success" && readerPageName !== pageParam.value)
    ) return
    let cancelled = false
    let frame = 0
    onCleanup(() => {
      cancelled = true
      if (frame) cancelAnimationFrame(frame)
    })
    void nextTick().then(() => {
      if (cancelled) return
      frame = requestAnimationFrame(() => {
        if (!cancelled) {
          void nuxtApp.callHook("reader:page-ready", routeFullPath, status === "success")
        }
      })
    })
  }, { flush: "post", immediate: true })
const contentsOpen = computed(
  () => !sourceInfoRequested.value
    && contentsRequested.value
    && (reader.value?.parts.length ?? 0) > 0
)
const sourceInfoOpen = computed(() => sourceInfoRequested.value && reader.value !== null)
onMounted(() => {
  rawFullPath.value = readerFullPathWithFragment(rawFullPath.value, browserFullPath())
})
const primaryReaderFailed = computed(
  () => data.value?.status === "error" &&
    data.value.identity === readerRequestIdentity.value
)
const etextReader = computed(() => readerPage.value?.mediaType === "etext" ? readerPage.value : null)
const facsimileReader = computed(
  () => readerPage.value?.mediaType === "faksimil" ? readerPage.value : null
)
const focusMode = computed(() => route.query.fokus !== undefined)
const readerTitleTooltip = computed(() => reader.value
  ? usefulLibraryTooltipText(reader.value.fullTitle, reader.value.title)
  : "")
const focusHref = computed(() => readerFocusFullPath(searchNavigationFullPath.value, true))
const focusNeutralHref = computed(() => readerFocusFullPath(searchNavigationFullPath.value, false))
const focusBarVisible = ref(true)
const focusStateKey = [authorParam.value, titleParam.value, mediaTypeParam.value].join(":")
const focusNightMode = useState(`reader-focus-night:${focusStateKey}`, () => false)
const focusTextScale = useState(`reader-focus-scale:${focusStateKey}`, () => 1)
const focusTextScaleInitialized = useState(
  `reader-focus-scale-initialized:${focusStateKey}`,
  () => false
)
const readerMain = ref<HTMLElement | null>(null)
const focusEtext = shallowRef<HTMLElement | null>(null)
watch([readerMain, etextReader, focusMode], () => {
  focusEtext.value = focusMode.value
    ? readerMain.value?.querySelector<HTMLElement>(":scope > .etext") ?? null
    : null
}, { flush: "post", immediate: true })
const focusEtextHeight = useElementLayoutHeight(focusEtext)
// Läsfokus scales only the etext column (see reader.scss), so the scaled text
// stays centred and within the window instead of widening the whole page. The
// transform leaves the layout height unscaled, so reader.scss also needs the
// unscaled height to make the page end where the scaled text ends.
const focusReaderStyle = computed(() => {
  if (!focusMode.value || !etextReader.value) return undefined
  return {
    "--reader-focus-scale": String(focusTextScale.value),
    ...(focusEtextHeight.value === null
      ? {}
      : { "--reader-focus-etext-height": `${focusEtextHeight.value}px` })
  }
})
const ocrMode = computed(() => Boolean(
  explicitOcrRequested.value && facsimileReader.value?.ocrOverlay
))
// history.state is not reactive; bumped when the pinned generation is replaced.
const rememberedSearchSnapshotVersion = ref(0)
const searchState = computed(() => {
  const current = readerPage.value
  if (!current?.searchable) return null
  const state = parseCanonicalSearchState()
  void rememberedSearchSnapshotVersion.value
  if (!state || state.snapshot !== null || !import.meta.client) return state
  const snapshot = restoredWorkSearchSnapshot(window.history.state,
    workSearchSnapshotIdentity(current.workId, current.mediaType, state))
  return snapshot ? { ...state, snapshot } : state
})
const searchReturnHref = computed(() => parseTextSearchReturnHref(
  { ...route.query, ...rawTextSearchReturnQuery(rawFullPath.value) }
))
const hasActiveSearchOrigin = computed(() => searchReturnHref.value !== null &&
  typeof route.query.q === "string" && typeof route.query.hit === "string"
)
const searchNavigationFullPath = computed(() => {
  const snapshot = hitResponse.value?.snapshot ?? searchState.value?.snapshot
  return route.query.q !== undefined && snapshot && route.query.snapshot === undefined
    ? readerFullPathWithQueryValue(rawFullPath.value, "snapshot", snapshot)
    : rawFullPath.value
})
const selectedFacsimileSize = computed<ReaderFacsimileSize | null>(() => {
  const currentReader = facsimileReader.value
  if (!currentReader) return null
  const raw = route.query.storlek
  if (typeof raw === "string" && /^[1-5]$/.test(raw)) {
    const size = Number(raw) as ReaderFacsimileSize
    if (currentReader.sources.some(source => source.size === size)) return size
  }
  return currentReader.preferredSize
})
const focusSmallerSize = computed(() => {
  const current = selectedFacsimileSize.value
  return current === null || !facsimileReader.value
    ? undefined
    : adjacentFacsimileSize(facsimileReader.value.sources, current, -1)
})
const focusLargerSize = computed(() => {
  const current = selectedFacsimileSize.value
  return current === null || !facsimileReader.value
    ? undefined
    : adjacentFacsimileSize(facsimileReader.value.sources, current, 1)
})
const focusSmallerSizeEnabled = computed(() => focusSmallerSize.value !== undefined)
const focusLargerSizeEnabled = computed(() => focusLargerSize.value !== undefined)
const focusParts = computed(() => reader.value?.parts.map(part => ({
  href: pageHref(part.start_page_name),
  label: part.nav_title || part.short_title || part.title
})) ?? [])
const alternateMediaHref = computed(() => {
  const alternate = reader.value?.alternateMedia
  return alternate
    ? readerMediaFullPath(searchNavigationFullPath.value, alternate.pageName, alternate.mediaType)
    : null
})
const pageRouteDraftName = ref(pageParam.value)
let pendingPageNavigations = 0
let pageNavigationGeneration = 0
let pageNavigationChain = Promise.resolve()
let pageNavigationDisposed = false
const pageNavigationOwnerIdentity = readerRouteOwnerIdentity(route.params)
function disposePageNavigation(): void {
  pageNavigationDisposed = true
  pageNavigationGeneration += 1
}
const removePageNavigationAfterEach = router.afterEach((to, _from, failure) => {
  if (!failure && readerRouteOwnerIdentity(to.params) !== pageNavigationOwnerIdentity) {
    disposePageNavigation()
  }
})
onBeforeUnmount(() => {
  removePageNavigationAfterEach()
  disposePageNavigation()
})
watch(pageParam, pageName => {
  if (pendingPageNavigations === 0) pageRouteDraftName.value = pageName
}, { flush: "sync" })
function draftAdjacentPageName(direction: -1 | 1): string | null {
  const currentReader = reader.value
  if (!currentReader) return null
  return adjacentReaderPageName(
    currentReader.pageMap,
    pageRouteDraftName.value,
    currentReader.pageStep,
    direction === 1 ? "next" : "previous"
  )
}
const draftPreviousPageName = computed(() => draftAdjacentPageName(-1))
const draftNextPageName = computed(() => draftAdjacentPageName(1))
async function pushReaderPage(href: string): Promise<void> {
  const historyState = import.meta.client ? window.history.state : null
  const previousCurrent = historyState?.current
  // Router persists this state in its own push commit, with no extra history
  // write. A rejected/canceled push must leave the original state unchanged.
  if (historyState) historyState.current = rawFullPath.value
  try {
    await router.push(href)
  } finally {
    if (historyState && window.history.state === historyState) {
      historyState.current = previousCurrent
    }
  }
}
function queueReaderPage(pageName: string): void {
  if (pageNavigationDisposed) return
  const currentReader = reader.value
  if (!currentReader?.pageMap.some(page => page.page_name === pageName)) return
  const generation = ++pageNavigationGeneration
  pageRouteDraftName.value = pageName
  const href = pageHref(pageName)
  pendingPageNavigations += 1
  pageNavigationChain = pageNavigationChain
    .then(async () => {
      if (pageNavigationDisposed) return
      try {
        await pushReaderPage(href)
      } catch {
        if (!pageNavigationDisposed && generation === pageNavigationGeneration) {
          pageRouteDraftName.value = pageParam.value
        }
      }
    })
    .finally(() => {
      pendingPageNavigations -= 1
      if (!pageNavigationDisposed && pendingPageNavigations === 0) {
        pageRouteDraftName.value = pageParam.value
      }
    })
}
function queueReaderHref(href: string): void {
  const target = reader.value?.pageMap.find(page => pageHref(page.page_name) === href)
  if (target) queueReaderPage(target.page_name)
}
type SliderDraft = Readonly<{
  identity: string
  rawIndex: number
}>

const sliderDraft = ref<SliderDraft | null>(null)
const sliderKeyboardPending = ref(false)
const sliderMaximum = computed(() => reader.value?.sliderMaximum ?? null)
const sliderDraftIndex = computed(() => {
  const draft = sliderDraft.value
  const maximum = sliderMaximum.value
  if (!draft || maximum === null || draft.identity !== readerRequestIdentity.value) return null
  return Math.min(maximum, Math.max(0, draft.rawIndex))
})
const pageRouteDraftIndex = computed(() => reader.value?.pageMap.find(
  page => page.page_name === pageRouteDraftName.value
)?.page_index ?? reader.value?.pageIndex ?? 0)
const sliderValue = computed(() => sliderDraftIndex.value ?? pageRouteDraftIndex.value)
const sliderPercent = computed(() => {
  const maximum = sliderMaximum.value
  if (maximum === null || maximum === 0) return null
  return sliderValue.value / maximum * 100
})
function sliderPageName(rawIndex: number): string {
  return reader.value?.pageMap.find(page => page.page_index === rawIndex)?.page_name ?? String(rawIndex)
}
const sliderValueText = computed(() => `Sida ${sliderPageName(sliderValue.value)}`)
const sliderBubbleStyles = computed(() => {
  if (searchState.value) return { left: "calc(100% - 10px)" }
  if (sliderPercent.value === null) return undefined
  return { left: readerSliderGeometryStyles(sliderPercent.value).selectionWidth }
})
function sliderRawValue(event: Event): number | null {
  const maximum = sliderMaximum.value
  if (maximum === null || !(event.currentTarget instanceof HTMLInputElement)) return null
  const value = event.currentTarget.valueAsNumber
  return Number.isInteger(value) && value >= 0 && value <= maximum ? value : null
}
function previewSlider(rawIndex: number): void {
  sliderDraft.value = {
    identity: readerRequestIdentity.value,
    rawIndex
  }
}
function clearSliderDraft(): void {
  sliderDraft.value = null
  sliderKeyboardPending.value = false
}
function previewSliderInput(event: Event): void {
  const rawIndex = sliderRawValue(event)
  if (rawIndex !== null) previewSlider(rawIndex)
}
function commitSliderDraft(): void {
  const draft = sliderDraft.value
  const currentReader = reader.value
  if (!draft || !currentReader || draft.identity !== readerRequestIdentity.value) {
    clearSliderDraft()
    return
  }
  const target = currentReader.pageMap.find(page => page.page_index === draft.rawIndex)
  sliderKeyboardPending.value = false
  if (!target || target.page_name === currentReader.pageName) {
    sliderDraft.value = null
    return
  }
  queueReaderPage(target.page_name)
}
function handleSliderChange(): void {
  if (!sliderKeyboardPending.value) commitSliderDraft()
}
function sliderKeyboardGuarded(event: KeyboardEvent): boolean {
  return event.altKey || event.ctrlKey || event.metaKey
}
function sliderKeyboardTarget(event: KeyboardEvent): number | null {
  const maximum = sliderMaximum.value
  if (maximum === null || sliderKeyboardGuarded(event)) return null
  const current = sliderValue.value
  switch (event.key) {
    case "ArrowLeft":
    case "ArrowDown":
      return Math.max(0, current - 1)
    case "ArrowRight":
    case "ArrowUp":
      return Math.min(maximum, current + 1)
    case "PageDown":
      return Math.max(0, current - Math.max(1, Math.round(maximum * 0.1)))
    case "PageUp":
      return Math.min(maximum, current + Math.max(1, Math.round(maximum * 0.1)))
    case "Home":
      return 0
    case "End":
      return maximum
    default:
      return null
  }
}
function handleSliderKeydown(event: KeyboardEvent): void {
  const target = sliderKeyboardTarget(event)
  if (target === null) return
  event.preventDefault()
  event.stopPropagation()
  sliderKeyboardPending.value = true
  previewSlider(target)
}
function handleSliderKeyup(event: KeyboardEvent): void {
  if (sliderKeyboardTarget(event) === null || !sliderKeyboardPending.value) return
  event.preventDefault()
  event.stopPropagation()
  commitSliderDraft()
}
const readerSliderStyles = computed(() => {
  const geometry = readerSliderGeometryStyles(
    sliderPercent.value ?? reader.value?.sliderPercent ?? 0
  )
  return {
    pointer: { left: geometry.pointerLeft },
    selection: { width: geometry.selectionWidth }
  }
})
const pageTitle = computed(
  () => missingReader.value && !sourceInfoRequested.value
    ? `${missingReader.value.title} – sidan kan inte hittas | Litteraturbanken`
    : readerDocumentTitle(reader.value, sourceInfoRequested.value)
)
const currentPart = computed(() => {
  const currentReader = reader.value
  if (!currentReader || currentReader.currentPartIndex === null) return null
  return currentReader.parts[currentReader.currentPartIndex] ?? null
})
const currentPartLabel = computed(() => {
  const part = currentPart.value
  return part ? (part.nav_title || part.short_title || part.title) : ""
})

function currentPartAuthorLabel(index: number): string {
  const part = currentPart.value
  const author = part?.authors[index]
  if (!part || !author) return ""
  return readerManifestPartAuthorLabel(author, part.authors.length > 1)
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError"
}

let activeHitRequestController: AbortController | null = null
let hitNavigationController: AbortController | null = null
onBeforeUnmount(() => {
  activeHitRequestController?.abort()
  cancelPendingHitNavigation()
})

async function recoverSavedSearch(
  currentReader: ReaderPage, state: CanonicalSearchState, signal: AbortSignal,
  savedHit?: WorkSearchHit | null
) {
  const fromWordId = savedHit?.start_word_id ?? route.query.traff
  const toWordId = savedHit?.end_word_id ?? route.query.traffslut
  return recoverWorkSearchHit({
    workId: currentReader.workId, pageIndex: currentReader.pageIndex,
    pageName: currentReader.pageName, hitIndex: state.hit,
    ...(typeof fromWordId === "string" && typeof toWordId === "string"
      ? { fromWordId, toWordId } : {})
  }, async (offset, limit, snapshot) => {
    const result = await runtimeClient.GET("/works/{work_id}/search-hits", {
      signal, params: { path: { work_id: currentReader.workId }, query: {
        media_type: currentReader.mediaType, query: state.query, offset, limit,
        word_forms: state.wordForms, include_older_spellings: state.includeOlderSpellings,
        prefix: state.prefix, suffix: state.suffix, snapshot: snapshot ?? undefined
      } }
    })
    if (result.error || !isExpectedHitResponse(result.data, { ...state, snapshot },
      offset, currentReader.workId, currentReader.mediaType, currentReader.pageMap, offset, limit)) {
      throw new Error("Cannot recover saved search")
    }
    return result.data
  })
}

function pinWorkSearchSnapshot(state: CanonicalSearchState, snapshot: string): void {
  const current = reader.value
  if (!import.meta.client || !current) return
  rememberWorkSearchSnapshot(window.history,
    workSearchSnapshotIdentity(current.workId, current.mediaType, state), snapshot)
  rememberedSearchSnapshotVersion.value += 1
}

// Production addresses carry no generation: the recovered one is pinned on the
// history entry, as an unpinned address's first generation is.
function recoveredSearchPath(
  state: CanonicalSearchState, snapshot: string, hit: WorkSearchHit | null
): string {
  let path = rawFullPath.value
  if (route.query.snapshot !== undefined) {
    path = readerFullPathWithQueryValue(path, "snapshot", snapshot)
  } else {
    pinWorkSearchSnapshot(state, snapshot)
  }
  if (!hit) return path
  if (route.query.q !== undefined) return readerFullPathWithQueryValue(path, "hit", String(hit.index))
  return withWorkSearchHitQuery(path, hit)
}

async function applyRecoveredSearch(
  state: CanonicalSearchState, snapshot: string, hit: WorkSearchHit | null
): Promise<void> {
  const path = recoveredSearchPath(state, snapshot, hit)
  if (path !== rawFullPath.value) await navigateRawFullPath(path, true, rawFullPath.value)
}

// The selected page and hit are cursors inside a search, not a new search.
const hitSearchIdentity = computed(() => {
  const current = reader.value
  const state = searchState.value
  return current && state
    ? workSearchSnapshotIdentity(current.workId, current.mediaType, state)
    : "inactive"
})
const hitFetch = await useAsyncData(
  `reader-hit:${authorParam.value}:${titleParam.value}:${mediaTypeParam.value}`,
      async (_nuxtApp, { signal }) => {
        activeHitRequestController?.abort()
        activeHitRequestController = null
        const identity = hitSearchIdentity.value
        const state = searchState.value
        const currentReader = readerPage.value
        if (
          !state ||
          !currentReader ||
          currentReader.pageName !== pageParam.value
        ) {
          return { status: "inactive" as const, identity }
        }
        const controller = new AbortController()
        activeHitRequestController = controller
        const requestSignal = AbortSignal.any([signal, controller.signal])
        const offset = Math.max(state.hit - 1, 0)
        try {
          const result = await runtimeClient.GET("/works/{work_id}/search-hits", {
            signal: requestSignal,
            params: {
              path: { work_id: currentReader.workId },
              query: {
                media_type: currentReader.mediaType,
                query: state.query,
                offset,
                limit: 3,
                word_forms: state.wordForms,
                include_older_spellings: state.includeOlderSpellings,
                prefix: state.prefix,
                suffix: state.suffix,
                snapshot: state.snapshot ?? undefined
              }
            }
          })
          if (requestSignal.aborted || identity !== hitSearchIdentity.value) {
            return { status: "inactive" as const, identity }
          }
          if (isSnapshotUnavailable(result)) {
            const recovered = await recoverSavedSearch(currentReader, state, requestSignal)
            return { status: "recovered" as const, identity, ...recovered }
          }
          if (result.error || !isExpectedHitResponse(
            result.data,
            state,
            offset,
            currentReader.workId,
            currentReader.mediaType,
            currentReader.pageMap,
            state.hit
          )) {
            return { status: "error" as const, identity }
          }
          return { status: "success" as const, identity, response: result.data }
        } catch (error) {
          if (isAbortError(error) || identity !== hitSearchIdentity.value) {
            return { status: "inactive" as const, identity }
          }
          return { status: "error" as const, identity }
        } finally {
          if (activeHitRequestController === controller) activeHitRequestController = null
        }
      }
    )

// A saved URL can outlive an index generation. Replace only its search cursor;
// keep the book, page, options, return link and browser history entry intact.
onMounted(() => {
  watch(hitFetch.data, value => {
    if (value?.status !== "recovered" || value.identity !== hitSearchIdentity.value) return
    const state = searchState.value
    if (state) void applyRecoveredSearch(state, value.snapshot, value.hit)
  }, { immediate: true })
})

const hitResponse = computed(() => {
  const value = hitFetch.data.value
  return value?.status === "success" &&
    value.identity === hitSearchIdentity.value &&
    (!searchState.value?.snapshot || value.response.snapshot === searchState.value.snapshot)
    ? value.response
    : null
})
// Refresh only for a different search/snapshot or a hit outside the current
// result window. Cached same-page and cross-page navigation keeps the sidebar.
watch([hitSearchIdentity, () => searchState.value?.snapshot,
  () => searchState.value?.hit, () => reader.value?.pageName], () => {
  const state = searchState.value
  if (!state || !reader.value || reader.value.pageName !== pageParam.value) return
  const response = hitResponse.value
  if (response && (response.total_hits === 0 || workSearchHitAt(response.items, state.hit))) return
  void hitFetch.refresh()
})
watch(hitResponse, response => {
  const state = searchState.value
  const current = reader.value
  if (import.meta.client && response && state && current && route.query.snapshot === undefined) {
    rememberWorkSearchSnapshot(window.history,
      workSearchSnapshotIdentity(current.workId, current.mediaType, state), response.snapshot)
  }
}, { immediate: true, flush: "sync" })
const hitRequestFailed = computed(
  () => (hitFetch.data.value?.status === "error" &&
    hitFetch.data.value.identity === hitSearchIdentity.value)
    || (hitContinuationFailure.value?.identity === dialogNeutralIdentity.value && hitContinuationFailure.value.status === "error")
)
const hitContinuationFailure = shallowRef<{ identity: string, status: "error" } | null>(null)
const activeHit = computed(() => {
  if (!searchState.value || !hitResponse.value) return null
  return workSearchHitAt(hitResponse.value.items, searchState.value.hit)
})

function selectedHitIndex(rawHitIndex: unknown): number | null {
  if (typeof rawHitIndex !== "string" || !/^(?:0|[1-9]\d*)$/.test(rawHitIndex)) return null
  const index = Number(rawHitIndex)
  return Number.isSafeInteger(index) && index <= maximumNavigableHit ? index : null
}

function selectedHitRouteMatchesReader(currentReader: Pick<ReaderPage, "workId" | "mediaType">): boolean {
  if (route.query.s_lbworkid !== currentReader.workId) return false
  return route.query.s_mediatype === undefined
    || route.query.s_mediatype === currentReader.mediaType
}

type LegacyHighlightTarget = Readonly<{
  fromWordId: string
  pageIndex: number
  pageName: string
  toWordId: string
}>

const selectedSearchHit = computed<LegacyHighlightTarget | null>(() => {
  const currentReader = readerPage.value
  if (!currentReader?.searchable) return null
  if (route.query.q !== undefined || route.query.hit !== undefined) return null

  const rawQuery = route.query.s_query
  const fromWordId = route.query.traff
  const toWordId = route.query.traffslut
  const hitIndex = selectedHitIndex(route.query.hit_index)
  if (
    hitIndex === null ||
    typeof rawQuery !== "string" || rawQuery.trim().length < 1 || rawQuery.length > 200 ||
    !selectedHitRouteMatchesReader(currentReader) ||
    typeof fromWordId !== "string" || typeof toWordId !== "string"
  ) return null
  const from = workSearchWordPosition(fromWordId, currentReader.workId)
  const to = workSearchWordPosition(toWordId, currentReader.workId)
  if (!from || !to || from.scope !== to.scope || from.ordinal > to.ordinal ||
    !workSearchPositionMatchesHitPage(from, currentReader.pageIndex, currentReader.mediaType) ||
    !workSearchPositionMatchesHitPage(to, currentReader.pageIndex, currentReader.mediaType)) return null
  return { fromWordId, toWordId, pageIndex: currentReader.pageIndex, pageName: currentReader.pageName }
})
const previousHit = computed(() => {
  if (!searchState.value || !hitResponse.value) return null
  const index = searchState.value.hit - 1
  return index <= maximumNavigableHit ? workSearchHitAt(hitResponse.value.items, index) : null
})
const nextHit = computed(() => {
  if (!searchState.value || !hitResponse.value) return null
  const index = searchState.value.hit + 1
  return index <= maximumNavigableHit ? workSearchHitAt(hitResponse.value.items, index) : null
})
const highlightHit = computed(() => {
  if (selectedSearchHit.value) return selectedSearchHit.value
  return activeHit.value && isExactWorkSearchHit(activeHit.value)
    ? {
        fromWordId: activeHit.value.highlight.from_word_id,
        toWordId: activeHit.value.highlight.to_word_id,
        pageIndex: activeHit.value.page_index,
        pageName: activeHit.value.page_name
      }
    : null
})
const markedReaderHtml = computed<ManagedAssetHtml<"reader-etext">>(() => {
  const currentReader = etextReader.value
  if (!currentReader) return emptyRenderableHtml()
  const hit = highlightHit.value
  if (!hit) return currentReader.html
  return markReaderSearchEtextHtml(currentReader.html, {
    fromWordId: hit.fromWordId,
    hitPageIndex: hit.pageIndex,
    hitPageName: hit.pageName,
    pageIndex: currentReader.pageIndex,
    pageName: currentReader.pageName,
    toWordId: hit.toWordId
  })
})
const markedFacsimileReader = computed(() => {
  const currentReader = facsimileReader.value
  if (!currentReader) return null
  const overlay = currentReader?.ocrOverlay
  const hit = highlightHit.value
  if (!overlay || !hit) return currentReader

  return {
    ...currentReader,
    ocrOverlay: {
      ...overlay,
      html: markReaderSearchOcrHtml(
        overlay.html,
        {
          fromWordId: hit.fromWordId,
          hitPageIndex: hit.pageIndex,
          hitPageName: hit.pageName,
          pageIndex: currentReader.pageIndex,
          pageName: currentReader.pageName,
          toWordId: hit.toWordId
        }
      )
    }
  }
})
const hitPosition = computed(() => {
  if (!searchState.value || !activeHit.value || !hitResponse.value) return null
  return `Sökträff ${formatSwedishCount(searchState.value.hit + 1)} av ${formatSwedishCount(hitResponse.value.total_hits)}`
})
const hitNavigationFailed = ref(false)
const hitMessage = computed(() => {
  if (!searchState.value) return null
  if (hitRequestFailed.value || hitNavigationFailed.value) {
    return "Sökträffen kunde inte hämtas."
  }
  if (hitResponse.value?.total_hits === 0) return "Inga träffar."
  if (hitResponse.value && !activeHit.value) return "Ingen sådan sökträff."
  if (activeHit.value && !isExactWorkSearchHit(activeHit.value)) return readerTargetUnavailableMessage
  return null
})

const gotoHitInputOpen = ref(false)
const gotoHitOrdinal = ref("")
const gotoHitInput = ref<HTMLInputElement | null>(null)
const gotoHitPending = ref(false)
let hitNavigationGeneration = 0

function cancelPendingHitNavigation(): void {
  hitNavigationGeneration += 1
  hitNavigationController?.abort()
  hitNavigationController = null
  gotoHitPending.value = false
  hitNavigationFailed.value = false
}

watch(rawFullPath, () => {
  cancelPendingHitNavigation()
  hitContinuationFailure.value = null
}, { flush: "sync" })

function toggleGotoHitInput(): void {
  gotoHitInputOpen.value = !gotoHitInputOpen.value
  if (gotoHitInputOpen.value) {
    void nextTick(() => gotoHitInput.value?.focus())
  }
}

type HitLookupContext = Readonly<{
  state: CanonicalSearchState
  response: WorkSearchHitsResponse
  currentReader: ReaderPage
  sourceIdentity: string
}>

function hitLookupContext(index: number): HitLookupContext | null {
  const state = searchState.value
  const response = hitResponse.value
  if (!state || !response) return null
  if (index < 0 || index >= response.total_hits || index > maximumNavigableHit) return null

  const currentReader = readerPage.value
  if (!currentReader || currentReader.pageName !== pageParam.value) return null
  return {
    state,
    response,
    currentReader,
    sourceIdentity: dialogNeutralIdentity.value
  }
}

function sameSearchState(
  current: CanonicalSearchState | null,
  expected: CanonicalSearchState
): boolean {
  if (!current) return false
  return current.query === expected.query
    && current.hit === expected.hit
    && current.snapshot === expected.snapshot
    && current.wordForms === expected.wordForms
    && current.includeOlderSpellings === expected.includeOlderSpellings
    && current.prefix === expected.prefix
    && current.suffix === expected.suffix
}

function hitLookupIsCurrent(context: HitLookupContext): boolean {
  if (dialogNeutralIdentity.value !== context.sourceIdentity) return false
  const latestReader = reader.value
  if (!latestReader) return false
  return latestReader.workId === context.currentReader.workId
    && latestReader.mediaType === context.currentReader.mediaType
    && latestReader.pageName === context.currentReader.pageName
    && sameSearchState(searchState.value, context.state)
}

async function fetchHitAtIndex(
  context: HitLookupContext,
  index: number,
  signal: AbortSignal
): Promise<WorkSearchHit | null> {
  const { currentReader, response, state } = context
  const pinnedState = { ...state, snapshot: response.snapshot }
  const offset = Math.max(index - 1, 0)
  const limit = 3
  const result = await runtimeClient.GET("/works/{work_id}/search-hits", {
    signal,
    params: {
      path: { work_id: currentReader.workId },
      query: {
        media_type: currentReader.mediaType,
        query: state.query,
        offset,
        limit,
        word_forms: state.wordForms,
        include_older_spellings: state.includeOlderSpellings,
        prefix: state.prefix,
        suffix: state.suffix,
        snapshot: pinnedState.snapshot
      }
    }
  })
  if (signal.aborted || !hitLookupIsCurrent(context)) return null
  if (isSnapshotUnavailable(result)) {
    const recovered = await recoverSavedSearch(currentReader, state, signal,
      workSearchHitAt(response.items, state.hit))
    if (signal.aborted || !hitLookupIsCurrent(context)) return null
    await applyRecoveredSearch(state, recovered.snapshot, recovered.hit)
    return null
  }
  if (result.error || !isExpectedHitResponse(
    result.data,
    pinnedState,
    offset,
    currentReader.workId,
    currentReader.mediaType,
    currentReader.pageMap,
    index,
    limit
  )) {
    hitContinuationFailure.value = { identity: context.sourceIdentity, status: "error" }
    return null
  }
  if (result.data.total_hits !== response.total_hits || !hitLookupIsCurrent(context)) return null
  hitFetch.data.value = { status: "success", identity: hitSearchIdentity.value, response: result.data }
  return workSearchHitAt(result.data.items, index)
}

async function hitAtIndex(index: number, signal: AbortSignal): Promise<WorkSearchHit | null> {
  const context = hitLookupContext(index)
  if (!context) return null

  const cached = workSearchHitAt(context.response.items, index)
  if (cached) return cached

  try {
    return await fetchHitAtIndex(context, index, signal)
  } catch {
    return null
  }
}

// Like production, the selected hit is hit_index, and its first and last words
// (which are highlighted) are traff/traffslut, each updated where it stands.
function withWorkSearchHitQuery(fullPath: string, hit: WorkSearchHit): string {
  const fragmentIndex = fullPath.indexOf("#")
  const fragment = fragmentIndex < 0 ? "" : fullPath.slice(fragmentIndex)
  const beforeHash = fragmentIndex < 0 ? fullPath : fullPath.slice(0, fragmentIndex)
  const queryIndex = beforeHash.indexOf("?")
  const replacements = new Map<string, string>([["hit_index", String(hit.index)]])
  if (isExactWorkSearchHit(hit)) {
    replacements.set("traff", hit.highlight.from_word_id)
    replacements.set("traffslut", hit.highlight.to_word_id)
  }
  const path = queryIndex < 0 ? beforeHash : beforeHash.slice(0, queryIndex)
  const segments = queryIndex < 0 ? [] : beforeHash.slice(queryIndex + 1).split("&")
  const query = replaceWorkSearchQuerySegments(
    segments,
    isExactWorkSearchHit(hit) ? new Set() : new Set(["traff", "traffslut"]),
    replacements
  )
  return `${path}?${query.join("&")}${fragment}`
}

function rawHitFullPath(hit: WorkSearchHit, sourceFullPath = rawFullPath.value): string {
  // A short q/hit address not yet rewritten moves to the production format.
  const state = searchState.value
  const source = state && new URLSearchParams(sourceFullPath.split("#", 1)[0]!.split("?")[1] ?? "").has("q")
    ? workSearchFullPath(state, sourceFullPath)
    : sourceFullPath
  const pagePath = isExactWorkSearchHit(hit)
    ? readerPageFullPath(source, hit.page_name)
    : source
  return withWorkSearchHitQuery(pagePath, hit)
}

// The generation a search was resolved against travels on the history entry,
// not in the address, so the next entry's requests stay on it.
function workSearchSnapshotEntryState(
  state: CanonicalSearchState | null, snapshot: string | undefined
): Record<string, unknown> {
  const current = reader.value
  if (!state || !snapshot || !current) return {}
  return { readerSearchSnapshot: {
    identity: workSearchSnapshotIdentity(current.workId, current.mediaType, state), snapshot
  } }
}

async function navigateToHit(index: number): Promise<void> {
  cancelPendingHitNavigation()
  const generation = hitNavigationGeneration
  if (searchState.value?.hit === index) {
    gotoHitInputOpen.value = false
    gotoHitOrdinal.value = ""
    return
  }
  const controller = new AbortController()
  hitNavigationController = controller
  gotoHitPending.value = !hitResponse.value || !workSearchHitAt(hitResponse.value.items, index)
  try {
    const hit = await hitAtIndex(index, controller.signal)
    if (generation !== hitNavigationGeneration) return
    if (!hit) {
      hitNavigationFailed.value = true
      gotoHitInput.value?.focus()
      return
    }
    gotoHitInputOpen.value = false
    gotoHitOrdinal.value = ""
    await navigateRawFullPath(rawHitFullPath(hit), false, rawFullPath.value,
      workSearchSnapshotEntryState(searchState.value, hitResponse.value?.snapshot))
  } finally {
    if (hitNavigationController === controller) hitNavigationController = null
    if (generation === hitNavigationGeneration) gotoHitPending.value = false
  }
}

function submitGotoHit(): void {
  if (!/^[1-9]\d*$/.test(gotoHitOrdinal.value)) {
    gotoHitInput.value?.focus()
    return
  }
  const ordinal = Number(gotoHitOrdinal.value)
  const totalHits = hitResponse.value?.total_hits ?? 0
  if (!Number.isSafeInteger(ordinal) || ordinal > totalHits) {
    gotoHitInput.value?.focus()
    return
  }
  void navigateToHit(ordinal - 1)
}

const workSearchOpen = ref(false)
const workSearchQuery = ref("")
const workSearchMessage = ref("")
const workSearchPending = ref(false)
const workSearchInput = ref<HTMLInputElement | null>(null)
let workSearchSubmissionController: AbortController | null = null
let workSearchSubmissionGeneration = 0

function cancelPendingWorkSearchSubmission(): void {
  workSearchSubmissionGeneration += 1
  workSearchSubmissionController?.abort()
  workSearchSubmissionController = null
  workSearchPending.value = false
}

watch(rawFullPath, cancelPendingWorkSearchSubmission, { flush: "sync" })
onBeforeUnmount(cancelPendingWorkSearchSubmission)
const workSearchLemma = ref(false)
const workSearchOlderSpellings = ref(true)
const workSearchPrefix = ref(false)
const workSearchSuffix = ref(false)

const workSearchOptions = computed<ReadonlyArray<{
  key: WorkSearchOption
  label: string
  selected: boolean
}>>(() => [
  {
    key: "default",
    label: "SÖK EFTER ORD ELLER FRAS",
    selected: !workSearchLemma.value && !workSearchPrefix.value && !workSearchSuffix.value
  },
  {
    key: "lemma",
    label: "INKLUDERA BÖJNINGSFORMER",
    selected: workSearchLemma.value
  },
  {
    key: "modernize",
    label: "INKLUDERA ÄLDRE STAVNINGSFORMER",
    selected: workSearchOlderSpellings.value
  },
  {
    key: "prefix",
    label: "SÖK EFTER ORDBÖRJAN",
    selected: workSearchPrefix.value
  },
  {
    key: "suffix",
    label: "SÖK EFTER ORDSLUT",
    selected: workSearchSuffix.value
  },
  {
    key: "infix",
    label: "SÖK EFTER DEL AV ORD",
    selected: workSearchPrefix.value && workSearchSuffix.value
  }
])

// Production (Angular) bookmarks and external links carry an in-work search as
// s_query/s_* plus hit_index. They are kept as-is in the address, but the
// search panel must show their phrase and options like a reader search does.
const legacyWorkSearchState = computed(() =>
  route.query.q === undefined && route.query.hit === undefined ? searchState.value : null
)
const legacyWorkSearchKey = computed(() => {
  const state = legacyWorkSearchState.value
  const current = readerPage.value
  return state && current
    ? workSearchSnapshotIdentity(current.workId, current.mediaType, state)
    : null
})

// The search last shown in the panel. A production search cannot be read while
// its reader page loads, and that pause must not reset the panel.
let syncedLegacyWorkSearchKey: string | null = null

function syncWorkSearchFromRoute(): void {
  const legacy = legacyWorkSearchState.value
  if (legacy) {
    syncedLegacyWorkSearchKey = legacyWorkSearchKey.value
    workSearchQuery.value = legacy.query.trim()
    workSearchLemma.value = legacy.wordForms
    workSearchOlderSpellings.value = legacy.includeOlderSpellings
    workSearchPrefix.value = legacy.prefix
    workSearchSuffix.value = legacy.suffix
    workSearchMessage.value = ""
    return
  }
  if (route.query.q === undefined && route.query.s_query !== undefined && !readerPage.value) return
  syncedLegacyWorkSearchKey = null
  const query = typeof route.query.q === "string" ? route.query.q : null
  workSearchQuery.value = query?.trim() ?? ""
  workSearchLemma.value = route.query.lemma === "1"
  workSearchOlderSpellings.value = route.query.ej_modern !== "1"
  workSearchPrefix.value = route.query.prefix === "1"
  workSearchSuffix.value = route.query.suffix === "1"
  workSearchMessage.value = ""
}

watch(
  [
    authorParam,
    titleParam,
    mediaTypeParam,
    () => route.query.q,
    () => route.query.lemma,
    () => route.query.ej_modern,
    () => route.query.prefix,
    () => route.query.suffix,
    () => route.query.s_query
  ],
  syncWorkSearchFromRoute,
  { immediate: true }
)
watch(legacyWorkSearchKey, key => {
  if (key !== null && key !== syncedLegacyWorkSearchKey) syncWorkSearchFromRoute()
})

watch(() => route.query.show_search_work, value => {
  workSearchOpen.value = value !== undefined
}, { immediate: true })

// Arriving at (or switching to) a legacy search opens the panel once; turning
// pages between its hits keeps whatever the reader chose afterwards.
let openedLegacyWorkSearchKey: string | null = null
watch(legacyWorkSearchKey, key => {
  if (key === null || key === openedLegacyWorkSearchKey) return
  openedLegacyWorkSearchKey = key
  workSearchOpen.value = true
}, { immediate: true })

// Earlier Stage builds wrote a short q/hit/snapshot address. Once its hit has
// loaded, it is replaced by the production address of the same search and hit,
// with the generation it was resolved against pinned on the history entry.
onMounted(() => {
  watch(hitResponse, response => {
    const state = searchState.value
    const current = reader.value
    if (!response || !state || !current || route.query.q === undefined) return
    const hit = workSearchHitAt(response.items, state.hit)
    if (!hit && response.total_hits !== 0) return
    // The rewrite is the same search: it leaves the panel as it is.
    openedLegacyWorkSearchKey = workSearchSnapshotIdentity(current.workId, current.mediaType, state)
    const searchFullPath = workSearchFullPath(state)
    void navigateRawFullPath(hit ? withWorkSearchHitQuery(searchFullPath, hit) : searchFullPath,
      true, rawFullPath.value, workSearchSnapshotEntryState(state, response.snapshot))
  }, { immediate: true })
})

function workSearchDisclosureFullPath(enabled: boolean): string {
  const fragmentIndex = rawFullPath.value.indexOf("#")
  const fragment = fragmentIndex < 0 ? "" : rawFullPath.value.slice(fragmentIndex)
  const beforeFragment = fragmentIndex < 0
    ? rawFullPath.value
    : rawFullPath.value.slice(0, fragmentIndex)
  const queryIndex = beforeFragment.indexOf("?")
  const path = queryIndex < 0 ? beforeFragment : beforeFragment.slice(0, queryIndex)
  const rawQuery = queryIndex < 0 ? "" : beforeFragment.slice(queryIndex + 1)
  const retained = replaceWorkSearchQuerySegments(
    rawQuery.length === 0 ? [] : rawQuery.split("&"),
    new Set(["show_search_work"]),
    new Map()
  )
  if (enabled) retained.push("show_search_work")
  return `${path}${retained.length > 0 ? `?${retained.join("&")}` : ""}${fragment}`
}

async function toggleWorkSearch(): Promise<void> {
  if (!reader.value?.searchable) return
  const enabled = !workSearchOpen.value
  if (!enabled) cancelPendingWorkSearchSubmission()
  workSearchMessage.value = ""
  await navigateRawFullPath(
    workSearchDisclosureFullPath(enabled),
    true,
    rawFullPath.value
  )
  // A legacy search opens the panel without show_search_work in the address,
  // so the route change alone may not toggle it.
  workSearchOpen.value = enabled
  if (enabled) {
    syncWorkSearchFromRoute()
    await nextTick()
    workSearchInput.value?.focus()
  }
}

function chooseWorkSearchOption(option: WorkSearchOption): void {
  cancelPendingWorkSearchSubmission()
  const next = nextWorkSearchOptions({
    lemma: workSearchLemma.value,
    olderSpellings: workSearchOlderSpellings.value,
    prefix: workSearchPrefix.value,
    suffix: workSearchSuffix.value
  }, option)
  workSearchLemma.value = next.lemma
  workSearchOlderSpellings.value = next.olderSpellings
  workSearchPrefix.value = next.prefix
  workSearchSuffix.value = next.suffix
}

const workSearchQueryKeys = new Set<string>([
  ...canonicalSearchKeys,
  ...legacySearchMarkerKeys,
  "show_search_work"
])

// Angular's $location query encoding, which production's addresses use.
function productionQueryComponent(value: string): string {
  return encodeURIComponent(value)
    .replace(/%40/g, "@").replace(/%3A/gi, ":").replace(/%24/g, "$")
    .replace(/%2C/gi, ",").replace(/%3B/gi, ";")
}

// Production's reading_controller searchWork() writes s_query, s_lbworkid,
// s_prefix, s_suffix, s_mediatype and s_word_form_only, in that order; flags
// are bare. Older spellings have no production reader option, so turning them
// off uses the s_include_modernized=false of production's text search links.
function appendWorkSearchQuery(
  segments: string[], state: CanonicalSearchState, workId: string, mediaType: string
): void {
  segments.push(`s_query=${productionQueryComponent(state.query)}`,
    `s_lbworkid=${productionQueryComponent(workId)}`)
  if (state.prefix) segments.push("s_prefix")
  if (state.suffix) segments.push("s_suffix")
  segments.push(`s_mediatype=${productionQueryComponent(mediaType)}`)
  if (!state.wordForms) segments.push("s_word_form_only")
  if (!state.includeOlderSpellings) segments.push("s_include_modernized=false")
}

const workSearchStateKeys = new Set([...workSearchQueryKeys].filter(key => key !== "show_search_work"))

/** The search's production address, without a hit (hit_index/traff/traffslut). */
function workSearchFullPath(
  state: CanonicalSearchState | null, sourceFullPath = rawFullPath.value
): string {
  if (state === null) return readerSearchNeutralFullPath(sourceFullPath)
  const current = reader.value
  if (!current) return sourceFullPath
  const fragmentIndex = sourceFullPath.indexOf("#")
  const fragment = fragmentIndex < 0 ? "" : sourceFullPath.slice(fragmentIndex)
  const beforeFragment = fragmentIndex < 0
    ? sourceFullPath
    : sourceFullPath.slice(0, fragmentIndex)
  const queryIndex = beforeFragment.indexOf("?")
  const path = queryIndex < 0 ? beforeFragment : beforeFragment.slice(0, queryIndex)
  const rawQuery = queryIndex < 0 ? "" : beforeFragment.slice(queryIndex + 1)
  // show_search_work keeps its place, as in production's $location.search().
  const retained = replaceWorkSearchQuerySegments(
    rawQuery.length === 0 ? [] : rawQuery.split("&"),
    workSearchOpen.value ? workSearchStateKeys : workSearchQueryKeys,
    new Map()
  )
  if (workSearchOpen.value && !retained.some(segment => decodedWorkSearchQueryKey(segment) === "show_search_work")) {
    retained.push("show_search_work")
  }
  appendWorkSearchQuery(retained, state, current.workId, current.mediaType)
  return `${path}?${retained.join("&")}${fragment}`
}

const closeWorkSearchHref = computed(() => workSearchFullPath(null))

type FirstWorkSearchHitResult =
  | Readonly<{ status: "empty", snapshot: string }>
  | Readonly<{ status: "error" }>
  | Readonly<{ status: "hit", hit: WorkSearchHit, snapshot: string }>

async function requestFirstWorkSearchHit(
  currentReader: Pick<ReaderPage, "workId" | "mediaType" | "pageMap">,
  state: CanonicalSearchState,
  signal: AbortSignal
): Promise<FirstWorkSearchHitResult> {
  const result = await runtimeClient.GET("/works/{work_id}/search-hits", {
    signal,
    params: {
      path: { work_id: currentReader.workId },
      query: {
        media_type: currentReader.mediaType,
        query: state.query,
        offset: 0,
        limit: 1,
        word_forms: state.wordForms,
        include_older_spellings: state.includeOlderSpellings,
        prefix: state.prefix,
        suffix: state.suffix,
        snapshot: state.snapshot ?? undefined
      }
    }
  })
  if (result.error || !isExpectedHitResponse(
    result.data,
    state,
    0,
    currentReader.workId,
    currentReader.mediaType,
    currentReader.pageMap,
    0,
    1
  )) return { status: "error" }
  const hit = workSearchHitAt(result.data.items, 0)
  if (hit) return { status: "hit", hit, snapshot: result.data.snapshot }
  return result.data.total_hits === 0
    ? { status: "empty", snapshot: result.data.snapshot }
    : { status: "error" }
}

async function submitWorkSearch(): Promise<void> {
  const query = workSearchQuery.value.trim()
  if (query.length < 1) {
    workSearchMessage.value = "Ange ett sökord eller en fras."
    workSearchInput.value?.focus()
    return
  }
  if (query.length > 200) {
    workSearchMessage.value = "Sökningen får vara högst 200 tecken."
    workSearchInput.value?.focus()
    return
  }
  const currentReader = reader.value
  if (!currentReader?.searchable) return
  const state: CanonicalSearchState = Object.freeze({
    query,
    hit: 0,
    snapshot: null,
    wordForms: workSearchLemma.value,
    includeOlderSpellings: workSearchOlderSpellings.value,
    prefix: workSearchPrefix.value,
    suffix: workSearchSuffix.value
  })
  await runWorkSearch(state)
}

async function runWorkSearch(state: CanonicalSearchState): Promise<void> {
  const currentReader = reader.value
  if (!currentReader?.searchable) return
  cancelPendingHitNavigation()
  cancelPendingWorkSearchSubmission()
  const generation = workSearchSubmissionGeneration
  const controller = new AbortController()
  workSearchSubmissionController = controller
  workSearchPending.value = true
  workSearchQuery.value = state.query
  try {
    const result = await requestFirstWorkSearchHit(currentReader, state, controller.signal)
    if (generation !== workSearchSubmissionGeneration) return
    // An earlier message stays until this search has an outcome, so the panel
    // does not shrink and regrow around the pending request.
    workSearchMessage.value = result.status === "error" ? "Sökningen kunde inte genomföras." : ""
    if (result.status === "error") return
    const searchFullPath = workSearchFullPath(state)
    const entryState = workSearchSnapshotEntryState(state, result.snapshot)
    if (result.status === "empty") {
      // Like the legacy reader, a search without hits stays on this page and
      // opens the hit panel so it can say "0 sökträffar".
      await navigateRawFullPath(searchFullPath, false, rawFullPath.value, entryState)
      return
    }
    await navigateRawFullPath(
      rawHitFullPath(result.hit, searchFullPath),
      false,
      rawFullPath.value,
      entryState
    )
  } catch (error) {
    if (generation === workSearchSubmissionGeneration && !isAbortError(error)) {
      workSearchMessage.value = "Sökningen kunde inte genomföras."
    }
  } finally {
    if (workSearchSubmissionController === controller) {
      workSearchSubmissionController = null
      workSearchPending.value = false
    }
  }
}

function closeWorkSearchHits(): void {
  cancelPendingHitNavigation()
  cancelPendingWorkSearchSubmission()
  workSearchOpen.value = false
  workSearchQuery.value = ""
  workSearchMessage.value = ""
  void navigateRawFullPath(workSearchFullPath(null), false, rawFullPath.value)
}

type LastPageView = {
  pageix: number
  pagename: string | undefined
  timestamp: string
  mediatype: "etext" | "faksimil"
  lbworkid: string
  author: string
  label: string
  url: string
}

function writeLastPageView(): void {
  const currentReader = readerPage.value
  if (!currentReader) return
  const current: LastPageView = {
    pageix: currentReader.pageIndex,
    pagename: currentReader.pageName,
    timestamp: new Date().toISOString(),
    mediatype: currentReader.mediaType,
    lbworkid: currentReader.workId,
    author: authorParam.value,
    label: currentReader.title,
    url: dialogNeutralIdentity.value
  }
  try {
    const raw = localStorage.getItem("lastPageViews")
    let parsed: unknown = []
    if (raw !== null) {
      try {
        parsed = JSON.parse(raw)
      } catch {
        // Malformed legacy data is treated as an empty history.
      }
    }
    const previous = Array.isArray(parsed) ? parsed : []
    const next = [
      current,
      ...previous.filter(value => {
        if (value === null || typeof value !== "object" || Array.isArray(value)) return true
        const record = value as Record<string, unknown>
        return record.lbworkid !== current.lbworkid || record.mediatype !== current.mediatype
      })
    ].slice(0, 50)
    localStorage.setItem("lastPageViews", JSON.stringify(next))
  } catch {
    // A storage failure must not break reading.
  }
}

onMounted(() => {
  if (currentReader.value) writeLastPageView()
})
watch(
  [dialogNeutralIdentity, () => reader.value?.pageName, readerLoadStatus],
  ([_historyIdentity, pageName, status]) => {
    if (status === "success" && pageName === pageParam.value) {
      writeLastPageView()
    }
  },
  { flush: "post" }
)

useSeoMeta({
  title: pageTitle,
  description: () => reader.value?.description
})

function readerHeadLinks(currentReader: ReaderPage | null): Array<{
  rel: "stylesheet"
  href: string
}> {
  if (!currentReader || currentReader.mediaType !== "etext") return []
  const links: Array<{ rel: "stylesheet", href: string }> = []
  if (currentReader.sharedStylesheetCss === null) {
    links.push({ rel: "stylesheet", href: currentReader.sharedStylesheetUrl })
  }
  if (currentReader.workStylesheetCss === null) {
    links.push({ rel: "stylesheet", href: currentReader.workStylesheetUrl })
  }
  return links
}

function readerHeadStyles(currentReader: ReaderPage | null): Array<{
  key: string
  textContent: ManagedStyleText<"reader-etext">
  "data-reader-shared-styles"?: string
  "data-reader-work-styles"?: string
}> {
  if (!currentReader || currentReader.mediaType !== "etext") return []
  const styles = []
  if (currentReader.sharedStylesheetCss) {
    styles.push({
      key: "reader-shared-styles",
      textContent: currentReader.sharedStylesheetCss,
      "data-reader-shared-styles": ""
    })
  }
  if (currentReader.workStylesheetCss) {
    styles.push({
      key: "reader-work-styles",
      textContent: currentReader.workStylesheetCss,
      "data-reader-work-styles": ""
    })
  }
  return styles
}

function readerBodyClass(): string {
  return [
    "focus page-reading ready",
    focusMode.value ? "reader-focus-mode" : "",
    focusMode.value && etextReader.value && focusNightMode.value ? "night" : "",
    contentsOpen.value || sourceInfoOpen.value ? "modal-open" : ""
  ].filter(Boolean).join(" ")
}

const openGraphOrigin = useState("reader-open-graph-origin", () => {
  if (import.meta.client) return window.location.origin
  const headers = useRequestHeaders(["host", "x-forwarded-host"])
  return readerOpenGraphOrigin({ forwardedHost: headers["x-forwarded-host"], host: headers.host })
})
const openGraphMeta = computed(() => {
  const current = readerPage.value
  if (!current || missingReader.value) return []
  const path = beforeFragment(rawFullPath.value).split("?")[0]!
  const author = readerOpenGraphAuthor(current.contributors)
  const excerpt = current.mediaType === "etext" ? readerOpenGraphExcerpt(current.html) : ""
  return readerOpenGraphMeta({
    url: `${openGraphOrigin.value}${path}`,
    imageUrl: `${openGraphOrigin.value}/og-image${path}`,
    title: readerOpenGraphTitle({
      partLabel: currentPartLabel.value,
      title: current.title,
      author,
      imprintYear: current.imprintYear
    }),
    description: readerOpenGraphDescription(excerpt, current.title, author),
    author
  })
})

useHead(() => ({
  bodyAttrs: {
    class: readerBodyClass()
  },
  meta: [
    ...openGraphMeta.value,
    ...(reader.value ? [{ name: "lbworkid", content: reader.value.workId }] : []),
    ...(currentPart.value?.title_id
      ? [{ name: "part", content: currentPart.value.title_id }]
      : [])
  ],
  link: readerHeadLinks(etextReader.value),
  style: readerHeadStyles(etextReader.value)
}))

function pageHref(pageName: string): string {
  return readerPageFullPath(searchNavigationFullPath.value, pageName)
}

function hitHref(hit: WorkSearchHit): string {
  return rawHitFullPath(hit)
}

function selectFacsimileSize(size: ReaderFacsimileSize): void {
  const identityMatchedReader = facsimileReader.value
  if (
    !identityMatchedReader
    || !identityMatchedReader.sources.some(source => source.size === size)
  ) return

  const sizeQueryValue = size === identityMatchedReader.preferredSize ? null : String(size)
  void navigateRawFullPath(
    readerFullPathWithQueryValue(searchNavigationFullPath.value, "storlek", sizeQueryValue),
    true,
    rawFullPath.value
  )
}

function activateFocus(): void {
  focusBarVisible.value = true
  focusNightMode.value = false
  void navigateRawFullPath(focusHref.value, true, rawFullPath.value)
}

function closeFocus(): void {
  void navigateRawFullPath(focusNeutralHref.value, true, rawFullPath.value)
}

function toggleFocusBar(): void {
  if (focusMode.value) focusBarVisible.value = !focusBarVisible.value
}

function queueReaderLink(event: MouseEvent, pageName: string): void {
  if (event.defaultPrevented || event.button !== 0
    || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  event.preventDefault()
  queueReaderPage(pageName)
}

function adjustFocusText(delta: number): void {
  focusTextScale.value = Math.min(2.5, Math.max(0.5, focusTextScale.value + delta))
}

function selectFocusFacsimileSize(delta: -1 | 1): void {
  const size = delta === -1 ? focusSmallerSize.value : focusLargerSize.value
  if (size !== undefined) selectFacsimileSize(size)
}

onMounted(() => {
  if (!focusTextScaleInitialized.value) {
    const viewportHeight = window.visualViewport?.height ?? window.innerHeight
    focusTextScale.value = Math.min(2.5, Math.max(0.5, viewportHeight / 900))
    focusTextScaleInitialized.value = true
  }
})

const showGotoInput = ref(false)
const gotoPage = ref("")
const gotoMessage = ref("")
const gotoInput = ref<HTMLInputElement | null>(null)
const contentsTrigger = ref<HTMLAnchorElement | null>(null)
const titleSourceInfoTrigger = ref<HTMLAnchorElement | null>(null)
const sidebarSourceInfoTrigger = ref<HTMLAnchorElement | null>(null)
let sourceInfoTrigger: HTMLElement | null = null
const contentsPartHrefs = computed(() => reader.value?.parts.map(
  part => pageHref(part.start_page_name)
) ?? [])
let contentsClosePending = false

function openContents(): void {
  if (contentsOpen.value) return
  void navigateRawFullPath(contentsHref.value, true, rawFullPath.value)
}

async function closeContents(): Promise<void> {
  if (!contentsOpen.value || contentsClosePending) return
  contentsClosePending = true
  try {
    await navigateRawFullPath(contentsNeutralFullPath.value, true)
    await nextTick()
    contentsTrigger.value?.focus()
  } finally {
    contentsClosePending = false
  }
}

function openSourceInfo(trigger: HTMLElement | null): void {
  if (sourceInfoOpen.value) return
  sourceInfoTrigger = trigger
  void navigateRawFullPath(sourceInfoHref.value, true, rawFullPath.value)
}

async function closeSourceInfo(): Promise<void> {
  if (!sourceInfoOpen.value) return
  await navigateRawFullPath(sourceInfoNeutralFullPath.value, true)
  await nextTick()
  sourceInfoTrigger?.focus()
  sourceInfoTrigger = null
}

function openSourceInfoFromTitle(): void {
  openSourceInfo(titleSourceInfoTrigger.value)
}

function openSourceInfoFromSidebar(): void {
  openSourceInfo(sidebarSourceInfoTrigger.value)
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const name = target.tagName.toLowerCase()
  return name === "input" || name === "textarea" || name === "select"
    || target.isContentEditable
}

function anotherDialogOwnsFocus(target: EventTarget | null): boolean {
  const focused = target instanceof HTMLElement
    ? target
    : document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null
  const dialog = focused?.closest<HTMLElement>('[role="dialog"]')
  return Boolean(dialog && !dialog.classList.contains("about"))
}

function readerDialogIsOpen(): boolean {
  return document.body.classList.contains("modal-open")
    || document.querySelector('[role="dialog"][aria-modal="true"]') !== null
}

function readerAtScrollEdge(direction: KeyboardNavigationDirection): boolean {
  return horizontalScrollEdge(direction, {
    contentWidth: document.documentElement.scrollWidth,
    scrollLeft: window.scrollX,
    viewportWidth: document.documentElement.clientWidth
  })
}

function readerTargetForAction(
  currentReader: ReaderPage,
  action: KeyboardNavigationAction
): string | null {
  if (action.kind === "adjacent") {
    return action.direction === "next" ? draftNextPageName.value : draftPreviousPageName.value
  }
  if (action.kind === "part") {
    return action.direction === "next"
      ? currentReader.nextPartPageName
      : currentReader.previousPartPageName
  }
  const draftPage = currentReader.pageMap.find(
    page => page.page_name === pageRouteDraftName.value
  )
  const offset = action.direction === "next" ? 10 : -10
  const targetPageIndex = (draftPage?.page_index ?? currentReader.pageIndex) + offset
  return currentReader.pageMap.find(page => page.page_index === targetPageIndex)?.page_name ?? null
}

function keyboardPageTarget(event: KeyboardEvent): string | null {
  const currentReader = readerPage.value
  if (!currentReader) return null
  const action = keyboardNavigationAction(event, {
    altArrowAction: "part",
    atEdge: readerAtScrollEdge,
    letterAction: "part"
  })
  return action ? readerTargetForAction(currentReader, action) : null
}

function handleReaderPagingKeydown(event: KeyboardEvent): void {
  if (
    event.defaultPrevented
    || event.isComposing
    || event.ctrlKey
    || event.metaKey
    || isEditableTarget(event.target)
    || isEditableTarget(document.activeElement)
    || readerDialogIsOpen()
  ) return

  const target = keyboardPageTarget(event)
  if (!target) return
  event.preventDefault()
  queueReaderPage(target)
}

const productionShortcutMessage = ref("")
let productionShortcutMessageTimer: ReturnType<typeof setTimeout> | null = null
let productionShortcutCopyQueue = Promise.resolve()

function showProductionShortcutMessage(message: string): void {
  productionShortcutMessage.value = message
  if (productionShortcutMessageTimer) clearTimeout(productionShortcutMessageTimer)
  productionShortcutMessageTimer = setTimeout(() => {
    productionShortcutMessage.value = ""
    productionShortcutMessageTimer = null
  }, 2200)
}

async function copyReaderWorkId(currentReader: Pick<ReaderPage, "editorWorkId" | "workId">): Promise<void> {
  const value = currentReader.editorWorkId || currentReader.workId
  showProductionShortcutMessage(
    await copyProductionValue(value) ? "Kopierade lbworkid" : "Kunde inte kopiera lbworkid"
  )
}

async function copyReaderUrn(currentReader: Pick<ReaderPage, "urn">): Promise<void> {
  const url = urnResolverUrl(currentReader.urn)
  if (!url) {
    showProductionShortcutMessage("Ingen urn hittades")
    return
  }
  showProductionShortcutMessage(
    await copyProductionValue(url) ? "Kopierade urn" : "Kunde inte kopiera urn"
  )
}

async function queueProductionShortcutCopy(action: () => Promise<void>): Promise<void> {
  productionShortcutCopyQueue = productionShortcutCopyQueue.then(action)
  await productionShortcutCopyQueue
}

async function handleProductionShortcutKeydown(event: KeyboardEvent): Promise<void> {
  const currentReader = reader.value
  if (!currentReader || isProductionShortcutGuarded(event)) return

  if (event.key === "i" || event.key === "F17") {
    event.preventDefault()
    await queueProductionShortcutCopy(() => copyReaderWorkId(currentReader))
    return
  }
  if (event.key === "u" || event.key === "F21") {
    event.preventDefault()
    await queueProductionShortcutCopy(() => copyReaderUrn(currentReader))
    return
  }
  if (event.key === "å" || event.key === "[") {
    const href = alternateMediaHref.value
    if (!href) return
    event.preventDefault()
    void router.push(href)
  }
}

function sourceInfoShortcutIsGuarded(event: KeyboardEvent): boolean {
  return event.defaultPrevented
    || event.isComposing
    || event.altKey
    || event.shiftKey
    || event.ctrlKey
    || event.metaKey
    || isEditableTarget(event.target)
    || anotherDialogOwnsFocus(event.target)
}

function handleSourceInfoKeydown(event: KeyboardEvent): void {
  if ((event.key !== "o" && event.key !== "F18") || sourceInfoShortcutIsGuarded(event)) return
  event.preventDefault()
  if (sourceInfoOpen.value) {
    void closeSourceInfo()
    return
  }
  openSourceInfo(document.activeElement instanceof HTMLElement
    ? document.activeElement
    : null)
}

function handleFocusEscapeKeydown(event: KeyboardEvent): void {
  if (
    event.key !== "Escape"
    || !focusMode.value
    || event.defaultPrevented
    || event.isComposing
    || event.ctrlKey
    || event.metaKey
    || isEditableTarget(event.target)
    || isEditableTarget(document.activeElement)
    || readerDialogIsOpen()
  ) return
  event.preventDefault()
  closeFocus()
}

onMounted(() => document.addEventListener("keydown", handleSourceInfoKeydown))
onBeforeUnmount(() => document.removeEventListener("keydown", handleSourceInfoKeydown))
onMounted(() => document.addEventListener("keydown", handleFocusEscapeKeydown))
onBeforeUnmount(() => document.removeEventListener("keydown", handleFocusEscapeKeydown))
onMounted(() => document.addEventListener("keydown", handleReaderPagingKeydown))
onBeforeUnmount(() => document.removeEventListener("keydown", handleReaderPagingKeydown))
onMounted(() => document.addEventListener("keydown", handleProductionShortcutKeydown))
onBeforeUnmount(() => {
  document.removeEventListener("keydown", handleProductionShortcutKeydown)
  if (productionShortcutMessageTimer) clearTimeout(productionShortcutMessageTimer)
})

function selectContentsPage(pageName: string): void {
  const currentReader = reader.value
  if (!currentReader || !currentReader.pageNames.includes(pageName)) return
  // Back should return to the reading page, without reopening its contents modal.
  void navigateRawFullPath(
    pageHref(pageName),
    false,
    contentsNeutralFullPath.value
  )
}

function toggleGoto(): void {
  showGotoInput.value = !showGotoInput.value
  gotoMessage.value = ""
  if (showGotoInput.value) {
    void nextTick(() => gotoInput.value?.focus())
  }
}

function submitGoto(): void {
  const currentReader = reader.value
  if (!currentReader || !currentReader.pageNames.includes(gotoPage.value)) {
    gotoMessage.value = "Sidan finns inte i verket."
    return
  }
  gotoMessage.value = ""
  showGotoInput.value = false
  queueReaderPage(gotoPage.value)
}

watch(gotoPage, () => {
  gotoMessage.value = ""
})

watch(readerRequestIdentity, () => {
  clearSliderDraft()
  showGotoInput.value = false
  gotoPage.value = ""
  gotoMessage.value = ""
})
</script>

<template>
  <div class="reader-page">
    <template v-if="reader">
      <section
        ref="readerMain"
        :class="[
          'reader_main',
          'state-not-parallel',
          { 'type-faksimil': facsimileReader, focus: focusMode, ocr: ocrMode }
        ]"
        :style="focusReaderStyle"
        :aria-label="`${reader.title}, sida ${reader.pageName}`"
        @click="toggleFocusBar"
      >
        <div v-if="missingReader" class="reader-missing-page">
          <p role="alert">Hittar ingen sida '{{ missingReader.pageName }}' i verket.</p>
          <NuxtLink
            v-if="missingReader.startPageName"
            :to="pageHref(missingReader.startPageName)"
          >Gå till första sidan</NuxtLink>
        </div>
        <ReaderEtextContent
          v-else-if="etextReader"
          :html="markedReaderHtml"
        />
        <ReaderFacsimileImage
          v-else-if="markedFacsimileReader && selectedFacsimileSize"
          :ocr-mode="ocrMode"
          :page="markedFacsimileReader"
          :selected-size="selectedFacsimileSize"
          @select-size="selectFacsimileSize"
        />
      </section>

      <ReaderDictionaryLookup />
      <LegacyNotice :message="productionShortcutMessage" />
      <ClientOnly>
        <ReaderFocusControls
          v-if="focusMode"
          :bar-visible="focusBarVisible"
          :larger-size-enabled="focusLargerSizeEnabled"
          :media-type="reader.mediaType"
          :next-href="draftNextPageName ? pageHref(draftNextPageName) : null"
          :night-mode="focusNightMode"
          :parts="focusParts"
          :previous-href="draftPreviousPageName ? pageHref(draftPreviousPageName) : null"
          :smaller-size-enabled="focusSmallerSizeEnabled"
          :start-href="reader.startPageName ? pageHref(reader.startPageName) : null"
          @adjust-text="adjustFocusText"
          @close="closeFocus"
          @navigate="queueReaderHref"
          @select-size="selectFocusFacsimileSize"
          @toggle-bar="toggleFocusBar"
          @toggle-night="focusNightMode = !focusNightMode"
        />
      </ClientOnly>

      <div v-if="searchState" class="reader-search-state sr-only" aria-live="polite">
        <p v-if="hitPosition" class="reader-search-position">{{ hitPosition }}</p>
        <p v-if="hitMessage" class="reader-search-message">{{ hitMessage }}</p>
      </div>

      <Teleport to="#toolkit-right">
          <aside
            class="reader-context my-[1em]"
            :class="{ 'has-search-hit': searchState, 'reader-context-ssr': !sidebarMounted }"
            aria-label="Läsinformation och sidnavigering"
          >
            <div class="mb-5 block">
              <div class="author min-h-[1em] mb-[0.3em] text-[1em] sc [&_a]:text-primary"><ReaderContributors :contributors="reader.contributors" /></div>
              <a
                ref="titleSourceInfoTrigger"
                v-reader-title-tooltip="readerTitleTooltip"
                class="title min-h-[1em]"
                :data-reader-title-tooltip-content="readerTitleTooltip || undefined"
                :href="sourceInfoHref"
                @click.prevent="openSourceInfoFromTitle"
              >{{ reader.title }}</a>
              <span v-if="reader.imprintYear"> ({{ reader.imprintYear }})</span>
            </div>
            <span v-if="!missingReader" class="reader-page-position sr-only mb-5 block">{{ pageRouteDraftName }} av {{ reader.pageCount }}</span>

            <hr class="mb-5 block mx-0 mt-0 w-[67%] border-[#d3d3d3] text-left">

            <div class="current_part mb-[3em] block h-[60px] text-[0.9em]">
              <template v-if="currentPart">
                <div class="header mb-[0.2em] sc [&_a]:text-primary">
                  <template
                    v-for="(partAuthor, index) in currentPart.authors"
                    :key="readerPartAuthorKey(partAuthor.author_id, index)"
                  >
                    <NuxtLink
                      :to="readerAuthorHref(partAuthor.author_id)"
                    >{{ currentPartAuthorLabel(index) }}</NuxtLink><span
                      v-if="index < currentPart.authors.length - 1"
                    >, </span>
                  </template>
                </div>
                <div
                  v-reader-title-tooltip.left.conditional="currentPart.title"
                  tabindex="0"
                ><p class="navtitle line-clamp-4 max-h-[5.2em] max-w-[85%] overflow-hidden leading-[1.3]">{{ currentPartLabel }}</p></div>
              </template>
            </div>

            <hr class="lower mb-5 block mx-0 mt-0 w-[67%] border-[#d3d3d3] text-left">

            <nav class="pager_ctrls reader-navigation mb-[0.8em] mt-[1.3em] block text-[0.9em] leading-none" aria-label="Sidnavigering">
              <NuxtLink
                v-if="reader.previousPartPageName"
                v-slot="{ navigate }"
                custom
                :to="pageHref(reader.previousPartPageName)"
              ><a
                class="prev_part mr-[2px] sc -my-[3px] inline-block py-[3px]"
                :href="pageHref(reader.previousPartPageName)"
                @click="navigate"
              >Gå bakåt en del</a></NuxtLink>
              <a
                v-else
                class="prev_part disabled mr-[2px] sc -my-[3px] inline-block py-[3px] [&_i]:cursor-default [&_i]:opacity-70 [&_i::before]:text-[#808080]"
                aria-disabled="true"
                tabindex="-1"
              >Gå bakåt en del</a>
              <br>
              <NuxtLink
                v-if="reader.nextPartPageName"
                v-slot="{ navigate }"
                custom
                :to="pageHref(reader.nextPartPageName)"
              ><a
                class="next_part mr-[2px] sc -my-[3px] inline-block py-[3px]"
                :href="pageHref(reader.nextPartPageName)"
                @click="navigate"
              >Gå till nästa del</a></NuxtLink>
              <a
                v-else
                class="next_part disabled mr-[2px] sc -my-[3px] inline-block py-[3px] [&_i]:cursor-default [&_i]:opacity-70 [&_i::before]:text-[#808080]"
                aria-disabled="true"
                tabindex="-1"
              >Gå till nästa del</a>
              <br>
              <NuxtLink
                v-if="reader.startPageName && reader.pageName !== reader.startPageName"
                v-slot="{ navigate }"
                custom
                :to="pageHref(reader.startPageName)"
              ><a
                class="mr-[2px] sc -my-[3px] inline-block py-[3px]"
                :href="pageHref(reader.startPageName)"
                @click="navigate"
              >Gå till första sidan</a></NuxtLink>
              <a
                v-else
                class="disabled mr-[2px] sc -my-[3px] inline-block py-[3px] [&_i]:cursor-default [&_i]:opacity-70 [&_i::before]:text-[#808080]"
                aria-disabled="true"
                tabindex="-1"
              >Gå till första sidan</a>
              <br>
              <NuxtLink
                v-if="reader.endPageName && reader.pageName !== reader.endPageName"
                v-slot="{ navigate }"
                custom
                :to="pageHref(reader.endPageName)"
              ><a
                class="mr-[2px] sc -my-[3px] inline-block py-[3px]"
                :href="pageHref(reader.endPageName)"
                @click="navigate"
              >Gå till sista sidan</a></NuxtLink>
              <a
                v-else
                class="disabled mr-[2px] sc -my-[3px] inline-block py-[3px] [&_i]:cursor-default [&_i]:opacity-70 [&_i::before]:text-[#808080]"
                aria-disabled="true"
                tabindex="-1"
              >Gå till sista sidan</a>
              <br>
              <form class="goto mb-[0.4em] block mr-[2px] sc" @submit.prevent="submitGoto"><button type="button" class="reader-action-button whitespace-nowrap" @click="toggleGoto">Gå till sida . . .
                <span v-if="!missingReader" class="pages mr-[3px] text-[0.8em]">{{ pageRouteDraftName }} av {{ reader.endPageName || reader.pageCount }}</span></button>
                <template v-if="showGotoInput">
                  <span class="goto-controls whitespace-nowrap"><input
                    ref="gotoInput"
                    v-model="gotoPage"
                    type="text"
                    aria-label="Gå till sida"
                    :aria-invalid="gotoMessage ? 'true' : undefined"
                    :aria-describedby="gotoMessage ? 'reader-goto-message' : undefined"
                  >
                  <button type="submit" class="goto-submit" aria-label="Gå till angiven sida" title="Gå till angiven sida"><i class="fa fa-angle-double-right" aria-hidden="true" /></button></span>
                  <span id="reader-goto-message" class="goto-message" role="alert">{{ gotoMessage }}</span>
                </template>
              </form>

              <a
                v-if="draftPreviousPageName"
                class="mr-[2px] sc -my-[3px] inline-block py-[3px]"
                rel="prev"
                :href="pageHref(draftPreviousPageName)"
                aria-label="Föregående sida"
                @click="queueReaderLink($event, draftPreviousPageName)"
              ><span class="submit btn navicon navicon-visual left" aria-hidden="true"><i class="fa fa-angle-left" /></span>{{ " " }}</a>
              <a
                v-else
                class="disabled mr-[2px] sc -my-[3px] inline-block py-[3px] [&_i]:cursor-default [&_i]:opacity-70 [&_i::before]:text-[#808080]"
                aria-disabled="true"
                aria-label="Föregående sida"
                tabindex="-1"
              ><span class="submit btn navicon navicon-visual left" aria-hidden="true"><i class="fa fa-angle-left" /></span>{{ " " }}</a>
              <a
                v-if="draftNextPageName"
                class="mr-[2px] sc -my-[3px] inline-block py-[3px]"
                rel="next"
                :href="pageHref(draftNextPageName)"
                aria-label="Nästa sida"
                @click="queueReaderLink($event, draftNextPageName)"
              ><span class="submit btn navicon navicon-visual right ml-[2px]" aria-hidden="true"><i class="fa fa-angle-right right ml-[2px]" /></span>{{ " " }}</a>
              <a
                v-else
                class="disabled mr-[2px] sc -my-[3px] inline-block py-[3px] [&_i]:cursor-default [&_i]:opacity-70 [&_i::before]:text-[#808080]"
                aria-disabled="true"
                aria-label="Nästa sida"
                tabindex="-1"
              ><span class="submit btn navicon navicon-visual right ml-[2px]" aria-hidden="true"><i class="fa fa-angle-right right ml-[2px]" /></span>{{ " " }}</a>

              <span class="expl small ml-1 mt-[14px] inline-block w-[170px] text-xs" aria-hidden="true">Du kan också bläddra med tangentbordets piltangenter.</span>
            </nav>

            <div v-if="!missingReader" class="w-11/12 mb-5 block">
              <span
                class="rzslider mt-3 slider-large"
                :class="{ active: sliderDraftIndex !== null }"
              >
                <span class="rz-base" aria-hidden="true">
                  <span class="rz-bar-wrapper"><span class="rz-bar" /></span>
                  <span class="rz-bar-wrapper"><span
                    class="rz-bar rz-selection"
                    :style="readerSliderStyles.selection"
                  /></span>
                </span>
                <span
                  class="rz-pointer rz-pointer-min"
                  :style="readerSliderStyles.pointer"
                  aria-hidden="true"
                />
                <span
                  v-if="sliderDraftIndex !== null"
                  class="rz-bubble rz-model-value"
                  :style="sliderBubbleStyles"
                  aria-hidden="true"
                >{{ sliderPageName(sliderDraftIndex) }}</span>
                <input
                  v-if="sliderMaximum !== null"
                  class="reader-slider-input"
                  type="range"
                  min="0"
                  :max="sliderMaximum"
                  step="1"
                  :value="sliderValue"
                  aria-label="Gå till sida"
                  :aria-valuetext="sliderValueText"
                  @input="previewSliderInput"
                  @change="handleSliderChange"
                  @keydown="handleSliderKeydown"
                  @keyup="handleSliderKeyup"
                  @blur="clearSliderDraft"
                  @pointercancel="clearSliderDraft"
                >
              </span>
            </div>

            <div class="subnav mt-10 mb-5 block whitespace-nowrap text-[0.9em] leading-none sc">
              <ul>
                <li v-if="reader.parts.length">
                  <a
ref="contentsTrigger"
                    class="-my-[3px] inline-block py-[3px]"
                    :href="contentsHref"
                    @click.prevent="openContents"
                  >Innehållsförteckning</a>
                </li>
                <li><a
ref="sidebarSourceInfoTrigger"
                  class="-my-[3px] inline-block py-[3px]"
                  :href="sourceInfoHref"
                  @click.prevent="openSourceInfoFromSidebar"
                >{{ reader.isDrama ? "Mer om pjäsen" : "Mer om boken" }}</a></li>
                <li><a class="-my-[3px] inline-block py-[3px]" :href="focusHref" @click.prevent="activateFocus">Läsfokus</a></li>
                <li v-if="reader.searchable">
                  <component
                    :is="sidebarMounted ? 'button' : 'a'"
                    :type="sidebarMounted ? 'button' : undefined"
                    class="reader-work-search-trigger reader-action-button"
                    :href="sidebarMounted ? undefined : workSearchDisclosureFullPath(!workSearchOpen)"
                    :aria-expanded="workSearchOpen"
                    @click.prevent="toggleWorkSearch"
                  >Sök i verket</component>
                  <ReaderWorkSearchDisclosure :open="workSearchOpen">
                    <div class="collapse-content">
                      <div class="header">
                        <div class="auth">
                          Sök i <span class="author min-h-[1em] mb-[0.3em] text-[1em] sc [&_a]:text-primary"><ReaderContributors
                            :contributors="reader.contributors"
                          /></span>
                        </div>
                        <div class="title min-h-[1em]">{{ reader.title }}</div>
                      </div>
                      <div
                        class="ctrls"
                        :class="{ searching: workSearchPending }"
                      >
                        <form @submit.prevent="submitWorkSearch">
                          <input
                            ref="workSearchInput"
                            v-model="workSearchQuery"
                            class="border border-gray-300"
                            type="search"
                            aria-label="Sök i verket"
                          >
                          <i class="spinner fa fa-spinner fa-pulse" aria-hidden="true" />
                          <button type="submit" class="submit btn">Sök</button>
                        </form>
                        <p v-if="workSearchMessage" class="work-search-message" role="status">
                          {{ workSearchMessage }}
                        </p>
                        <ul class="search_opts_widget inline-block">
                          <li
                            v-for="option in workSearchOptions"
                            :key="option.key"
                            class="hover:text-primary"
                          >
                            <span aria-hidden="true"><span>{{ option.selected ? "✓" : "" }}</span></span>
                            <button
                              type="button"
                              class="reader-action-button"
                              @click="chooseWorkSearchOption(option.key)"
                            ><span v-if="option.selected" class="sr-only">Valt: </span>{{ option.label }}</button>
                          </li>
                        </ul>
                      </div>
                    </div>
                  </ReaderWorkSearchDisclosure>
                </li>
                <li v-else aria-disabled="true">
                  <a class="disabled -my-[3px] inline-block py-[3px]" aria-disabled="true" tabindex="-1">Sök i verket</a>
                </li>
                <li>
                  <NuxtLink
                    class="-my-[3px] inline-block py-[3px]"
                    :to="{ path: '/s%C3%B6k', query: { avancerad: null, forfattare: reader.author.author_id } }"
                    no-prefetch
                  >
                    Sök i författarens texter
                  </NuxtLink>
                </li>
                <li v-if="reader.hasDramawebben">
                  <LazyReaderDramawebbenLink class="-my-[3px] inline-block py-[3px]" />
                </li>
                <li v-if="reader.hasNyaVagar" class="-ml-px">
                  <a
                    class="w-3/6 -ml-3 reader-nya-vagar -my-[3px] inline-block py-[3px]"
                    href="https://litteraturbanken.se/diktensmuseum/nya-vagar-inledning/"
                  ><img
                    class="object-contain"
                    :src="nyaVagarLogo"
                    alt="Logotyp för Nya vägar"
                  ></a>
                </li>
              </ul>
            </div>
            <nav
              v-if="!sidebarMounted && (searchState || hasActiveSearchOrigin)"
              class="reader-hit-navigation"
              aria-label="Sökträffsnavigering"
            >
              <a
                v-if="previousHit"
                rel="prev"
                :href="hitHref(previousHit)"
              >Föregående sökträff</a>
              <a
                v-if="nextHit"
                rel="next"
                :href="hitHref(nextHit)"
              >Nästa sökträff</a>
              <a :href="closeWorkSearchHref">Stäng träffvisningen</a>
              <a v-if="searchReturnHref" :href="searchReturnHref">Tillbaka till sökningen</a>
            </nav>
          </aside>
      </Teleport>
      <ClientOnly>
        <Teleport v-if="searchState || hasActiveSearchOrigin" to="#reader-hit-toolkit">
        <i
          v-if="searchState"
          class="spinner_search fa fa-spinner fa-pulse"
          :class="{ searching: hitFetch?.status.value === 'pending' || gotoHitPending }"
          aria-hidden="true"
        />
        <nav id="search_nav" class="active" aria-label="Sökträffsnavigering">
          <div v-if="searchState && hitResponse" class="text">
            <div>
              <span class="num">{{ formatSwedishCount(hitResponse.total_hits) }}</span>
              {{ hitResponse.total_hits === 1 ? "sökträff" : "sökträffar" }}
            </div>
            <div v-if="activeHit && isExactWorkSearchHit(activeHit)">
              Träff <span>{{ formatSwedishCount(activeHit.index + 1) }}</span>, sida {{ reader.pageName }}
            </div>
            <div v-else-if="activeHit">
              Träff <span>{{ formatSwedishCount(activeHit.index + 1) }}</span>
            </div>
          </div>
          <p v-if="searchState && hitMessage" class="text">{{ hitMessage }}</p>
          <ul class="ctrls">
            <template v-if="searchState && hitResponse">
            <li class="arrows">
              <NuxtLink
                v-if="previousHit"
                v-slot="{ navigate }"
                custom
                :to="hitHref(previousHit)"
              ><a
                rel="prev"
                :href="hitHref(previousHit)"
                aria-label="Föregående sökträff"
                @click="navigate"
              ><span class="submit btn navicon navicon-visual left" aria-hidden="true"><i class="fa fa-angle-left" /></span></a></NuxtLink>
              <button
                v-else
                rel="prev"
                class="submit btn navicon left"
                aria-label="Föregående sökträff"
                :disabled="!searchState || searchState.hit === 0 || gotoHitPending"
                @click="navigateToHit((searchState?.hit ?? 0) - 1)"
              ><i class="fa fa-angle-left" /></button>
              <NuxtLink
                v-if="nextHit"
                v-slot="{ navigate }"
                custom
                :to="hitHref(nextHit)"
              ><a
                rel="next"
                :href="hitHref(nextHit)"
                aria-label="Nästa sökträff"
                @click="navigate"
              ><span class="submit btn navicon navicon-visual" aria-hidden="true"><i class="fa fa-angle-right" /></span></a></NuxtLink>
              <button
                v-else
                rel="next"
                class="submit btn navicon"
                aria-label="Nästa sökträff"
                :disabled="!searchState || searchState.hit + 1 >= hitResponse.total_hits || gotoHitPending"
                @click="navigateToHit((searchState?.hit ?? 0) + 1)"
              ><i class="fa fa-angle-right" /></button>
            </li>
            <template v-if="hitResponse.total_hits > 0">
            <li><button type="button" class="reader-action-button" @click="navigateToHit(0)">Gå till första träffen</button></li>
            <li><button
              type="button"
              class="reader-action-button"
              @click="navigateToHit((hitResponse?.total_hits ?? 0) - 1)"
            >Gå till sista träffen</button></li>
            <li :class="{ open: gotoHitInputOpen }">
              <button type="button" class="reader-action-button" @click="toggleGotoHitInput">Gå direkt till träff . . .</button>
              <form v-show="gotoHitInputOpen" @submit.prevent="submitGotoHit">
                <input
                  ref="gotoHitInput"
                  v-model="gotoHitOrdinal"
                  class="border border-gray-300"
                  type="text"
                  aria-label="Träffnummer"
                >
                <button
                  type="submit"
                  class="direct-hit-submit"
                  aria-label="Gå till träff"
                  :disabled="gotoHitPending"
                ><i class="fa fa-angle-double-right" aria-hidden="true" /></button>
              </form>
            </li>
            </template>
            </template>
            <li><button type="button" class="reader-action-button" @click="closeWorkSearchHits">Stäng träffvisningen</button></li>
            <li v-if="searchReturnHref">
              <NuxtLink :to="searchReturnHref">Tillbaka till sökningen</NuxtLink>
            </li>
          </ul>
        </nav>
        </Teleport>
      </ClientOnly>
      <ReaderContentsDialog
        :open="contentsOpen"
        :contributors="reader.contributors"
        :title="reader.fullTitle"
        :imprint-year="reader.imprintYear"
        :parts="reader.parts"
        :part-hrefs="contentsPartHrefs"
        @close="closeContents"
        @select-page="selectContentsPage"
      />
      <ReaderSourceInfoDialog
        :open="sourceInfoOpen"
        :loading="sourceInfoLoading"
        :failed="sourceInfoFailed"
        :source-info="sourceInfo"
        :similar-works="similarWorks"
        @close="closeSourceInfo"
      />
    </template>
    <p
      v-else-if="primaryReaderFailed"
      class="reader-primary-error"
      role="alert"
    >Läsarsidan kunde inte hämtas.</p>
  </div>
</template>

<style lang="scss">
@use "~/assets/styles/reader";
</style>
