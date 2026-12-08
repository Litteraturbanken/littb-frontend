import {
  assertMethod,
  createError,
  getHeader,
  getRequestURL,
  readRawBody,
  sendStream,
  setResponseHeader,
  setResponseStatus,
  type H3Event
} from "h3"

import { correlationHeaders } from "./observability"
import { compressApiResponse } from "./api-response-compression"

type ProxyMethod = "GET" | "HEAD" | "POST"

const conditionalRequestHeaders = [
  "cache-control",
  "if-match",
  "if-modified-since",
  "if-none-match",
  "if-unmodified-since",
  "pragma"
] as const

const rangeRequestHeaders = ["range", "if-range"] as const

const requestHeadersByMethod = {
  GET: ["accept", ...conditionalRequestHeaders, ...rangeRequestHeaders],
  HEAD: ["accept", ...conditionalRequestHeaders, ...rangeRequestHeaders],
  POST: ["accept", ...conditionalRequestHeaders, "content-type"]
} as const satisfies Record<ProxyMethod, readonly string[]>

const responseHeaders = [
  "accept-ranges",
  "allow",
  "cache-control",
  "content-disposition",
  "content-language",
  "content-range",
  "content-type",
  "etag",
  "expires",
  "last-modified",
  "location",
  "retry-after",
  "vary",
  "www-authenticate"
] as const

export function assertProxyMethod(
  event: H3Event,
  methods: readonly ProxyMethod[]
): void {
  try {
    assertMethod(event, [...methods])
  } catch (error) {
    setResponseHeader(event, "Allow", methods.join(", "))
    throw error
  }
}

function invalidBackendPath(): never {
  throw createError({
    statusCode: 400,
    statusMessage: "Invalid backend path"
  })
}

export function safeBackendPath(value: string | undefined): string {
  if (!value) invalidBackendPath()

  const segments = value.split("/")
  if (
    segments.some(segment => !segment || segment === "." || segment === "..")
    || value.includes("\\")
    || [...value].some(character => {
      const codePoint = character.codePointAt(0) ?? 0
      return codePoint <= 31 || codePoint === 127
    })
  ) {
    invalidBackendPath()
  }

  return segments.map(encodeURIComponent).join("/")
}

function outboundHeaders(event: H3Event, method: ProxyMethod): Headers {
  const headers = new Headers(correlationHeaders(event))
  // Fetch decodes upstream encodings. Compress once at the browser boundary.
  headers.set("accept-encoding", "identity")
  for (const name of requestHeadersByMethod[method]) {
    const value = getHeader(event, name)
    if (value) headers.set(name, value)
  }
  return headers
}

type RedirectMapping = {
  backendBase: URL
  publicPrefix: string
}

// Like nginx proxy_redirect: a redirect to a backend URL under the proxied base
// becomes the same path under the public prefix, so the backend's internal
// origin never reaches the browser. Other locations pass through unchanged.
function publicLocation(location: string, target: string, mapping: RedirectMapping): string {
  let resolved: URL
  try {
    resolved = new URL(location, target)
  } catch {
    return location
  }
  const basePath = mapping.backendBase.pathname.replace(/\/$/u, "")
  if (resolved.origin !== mapping.backendBase.origin
    || (resolved.pathname !== basePath && !resolved.pathname.startsWith(`${basePath}/`))) {
    return location
  }
  const rest = resolved.pathname.slice(basePath.length)
  return `${mapping.publicPrefix}${rest || "/"}${resolved.search}${resolved.hash}`
}

// The public prefix is the request path without the segments the route
// forwards to the backend (none for the root route).
function redirectMapping(event: H3Event, base: string, forwardedSegments: number): RedirectMapping {
  const segments = getRequestURL(event).pathname.replace(/\/$/u, "").split("/")
  return {
    backendBase: new URL(base),
    publicPrefix: segments.slice(0, segments.length - forwardedSegments).join("/")
  }
}

function forwardResponseMetadata(
  event: H3Event,
  response: Response,
  target: string,
  mapping: RedirectMapping
): void {
  setResponseStatus(event, response.status, response.statusText)
  // OPDS clients need the EPUB size, including on HEAD/range responses.
  // Only preserve it for unencoded EPUBs whose bytes pass through unchanged.
  const mediaType = response.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase()
  const length = response.headers.get("content-length")
  if (mediaType === "application/epub+zip" && !response.headers.has("content-encoding")
    && length !== null && /^\d+$/.test(length)) {
    setResponseHeader(event, "content-length", Number(length))
  }

  for (const name of responseHeaders) {
    const value = response.headers.get(name)
    if (value === null) continue
    setResponseHeader(
      event,
      name,
      name === "location" ? publicLocation(value, target, mapping) : value
    )
  }
}

function abortOnDisconnect(event: H3Event, controller: AbortController): () => void {
  const abort = () => controller.abort()
  const abortUnfinishedResponse = () => {
    if (!event.node.res.writableEnded) abort()
  }
  event.node.req.once("aborted", abort)
  event.node.res.once("close", abortUnfinishedResponse)
  return () => {
    event.node.req.off("aborted", abort)
    event.node.res.off("close", abortUnfinishedResponse)
  }
}

async function proxyBackendTarget(
  event: H3Event,
  target: string,
  mapping: RedirectMapping
): Promise<void> {
  const method = event.method as ProxyMethod
  const controller = new AbortController()
  const removeAbortListeners = abortOnDisconnect(event, controller)
  try {
    const rawBody = method === "POST" ? await readRawBody(event, false) : undefined
    const body = rawBody === undefined ? undefined : Uint8Array.from(rawBody)
    const response = await fetch(target, {
      method,
      headers: outboundHeaders(event, method),
      body,
      redirect: "manual",
      signal: controller.signal
    })
    forwardResponseMetadata(event, response, target, mapping)
    const responseBody = compressApiResponse(event, response)
    if (!responseBody) {
      event.node.res.end()
      return
    }
    await sendStream(event, responseBody)
  } catch (error) {
    if (controller.signal.aborted) return
    throw createError({
      statusCode: 502,
      statusMessage: "Bad Gateway",
      cause: error
    })
  } finally {
    removeAbortListeners()
  }
}

export async function proxyBackendRequest(
  event: H3Event,
  base: string,
  path: string | undefined
): Promise<void> {
  assertProxyMethod(event, ["GET", "HEAD", "POST"])
  const safePath = safeBackendPath(path?.replace(/\/$/u, ""))
  const url = getRequestURL(event)
  // The router drops a trailing slash; keep it, since the backend tells
  // /x and /x/ apart and would otherwise redirect /x/ back to itself.
  const slash = url.pathname.endsWith("/") ? "/" : ""
  const target = `${base.replace(/\/$/u, "")}/${safePath}${slash}${url.search}`
  await proxyBackendTarget(event, target, redirectMapping(event, base, safePath.split("/").length))
}

export async function proxyBackendRootRequest(
  event: H3Event,
  base: string
): Promise<void> {
  assertProxyMethod(event, ["GET", "HEAD", "POST"])
  const target = `${base.replace(/\/$/u, "")}/${getRequestURL(event).search}`
  await proxyBackendTarget(event, target, redirectMapping(event, base, 0))
}
