import type { WorkManifestContributor } from "#shared/types/work-manifest"
import { readerAuthorContributionSuffix } from "#shared/utils/reader-author"

// Link-preview metadata for Reader pages, matching what the production
// snapshot service injects (snapshot-puppeteer src/og-preview.js): same
// title and description recipe, same 1200×630 JPEG served from /og-image/.

export const READER_OG_IMAGE_WIDTH = 1200
export const READER_OG_IMAGE_HEIGHT = 630
const EXCERPT_LINE_LIMIT = 4
const PRODUCTION_ORIGIN = "https://litteraturbanken.se"
const publicHosts = new Set([
  "litteraturbanken.se",
  "www.litteraturbanken.se",
  "stage.litteraturbanken.se",
  "red.litteraturbanken.se"
])
const localHosts = new Set(["localhost", "127.0.0.1", "[::1]"])
// Unhead weights: charset -20, viewport -15, title 10, styles 40–60. The
// named "critical" alias only lowers meta to 92, still after the styles.
export const READER_OG_TAG_PRIORITY = 11

function firstHeaderValue(value: string | undefined): string {
  return (value ?? "").split(",")[0]!.trim().toLowerCase()
}

function hostname(host: string): string {
  return host.startsWith("[") ? host.slice(0, host.indexOf("]") + 1) : host.split(":")[0]!
}

/**
 * The public origin that link previews should point at. Nuxt sits behind the
 * edge Caddy and the ingress, so Host is the internal service name; the edge
 * forwards the public host. Only known public hosts are trusted, anything else
 * falls back to production.
 */
export function readerOpenGraphOrigin(headers: {
  forwardedHost?: string
  host?: string
}): string {
  for (const candidate of [firstHeaderValue(headers.forwardedHost), firstHeaderValue(headers.host)]) {
    if (publicHosts.has(candidate)) return `https://${candidate}`
    if (localHosts.has(hostname(candidate))) return `http://${candidate}`
  }
  return PRODUCTION_ORIGIN
}

/** The sidebar author link text: name plus any contribution role. */
export function readerOpenGraphAuthor(contributors: readonly WorkManifestContributor[]): string | null {
  const first = contributors[0]
  if (!first) return null
  const suffix = readerAuthorContributionSuffix(first.author_type, first.role)
  return suffix ? `${first.full_name} ${suffix}` : first.full_name
}

/** "Del — Verk av Författare (år)", leaving out whatever is missing. */
export function readerOpenGraphTitle(parts: {
  partLabel: string | null
  title: string | null
  author: string | null
  imprintYear: string | null
}): string {
  let title = parts.partLabel?.trim() ?? ""
  if (parts.title) title = title ? `${title} — ${parts.title}` : parts.title
  if (parts.author) title = `${title} av ${parts.author}`
  const year = parts.imprintYear?.trim()
  if (year && /^\d{4}$/u.test(year)) title = `${title} (${year})`
  return title
}

/** The first verse lines of an etext page, joined with " / ". */
export function readerOpenGraphExcerpt(html: string): string {
  if (!html || typeof DOMParser === "undefined") return ""
  const document = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html")
  return Array.from(document.querySelectorAll("._l"))
    .slice(0, EXCERPT_LINE_LIMIT)
    .map(line => (line.textContent ?? "").replace(/\s+/gu, " ").trim())
    .filter(Boolean)
    .join(" / ")
}

export function readerOpenGraphDescription(
  excerpt: string,
  title: string | null,
  author: string | null
): string {
  return excerpt || `Läs ${title || "texten"} av ${author || "författaren"} på Litteraturbanken`
}

// A type alias, not an interface: unhead's meta input needs an index signature.
type ReaderOpenGraphMeta = {
  property?: string
  name?: string
  content: string
  tagPriority: number
}

/**
 * Tags render right after <title>: Slack only reads the first 32 KB, and the
 * inlined styles would otherwise push them far past that.
 */
export function readerOpenGraphMeta(preview: {
  url: string
  imageUrl: string
  title: string
  description: string
  author: string | null
}): ReaderOpenGraphMeta[] {
  const property = (key: string, content: string): ReaderOpenGraphMeta =>
    ({ property: key, content, tagPriority: READER_OG_TAG_PRIORITY })
  const name = (key: string, content: string): ReaderOpenGraphMeta =>
    ({ name: key, content, tagPriority: READER_OG_TAG_PRIORITY })
  return [
    property("og:type", "article"),
    property("og:url", preview.url),
    property("og:title", preview.title),
    property("og:description", preview.description),
    property("og:image", preview.imageUrl),
    property("og:image:type", "image/jpeg"),
    property("og:image:width", String(READER_OG_IMAGE_WIDTH)),
    property("og:image:height", String(READER_OG_IMAGE_HEIGHT)),
    property("og:site_name", "Litteraturbanken"),
    property("og:locale", "sv_SE"),
    name("twitter:card", "summary_large_image"),
    name("twitter:url", preview.url),
    name("twitter:title", preview.title),
    name("twitter:description", preview.description),
    name("twitter:image", preview.imageUrl),
    property("article:author", preview.author ?? "")
  ]
}
