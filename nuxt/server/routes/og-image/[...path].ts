import { createError, getRequestURL, setResponseHeader, setResponseStatus } from "h3"

import { assertProxyMethod } from "../../utils/backend-proxy"

// Link-preview images for Reader pages. On the production hosts the edge
// Caddy sends /og-image/* straight to the snapshot service; every other host
// (Stage) reaches Nuxt, which fetches the same rendering from there so the
// previews look identical.
const PREFIX = "/og-image/"
const forwardedResponseHeaders = ["cache-control", "content-length", "content-type", "etag", "last-modified"]

function invalidPath(): never {
  throw createError({ statusCode: 404, statusMessage: "No such Reader page" })
}

export default defineEventHandler(async event => {
  assertProxyMethod(event, ["GET", "HEAD"])
  const path = getRequestURL(event).pathname
  if (
    !path.startsWith(PREFIX)
    || !/\/sida\/[^/]+\/(?:etext|faksimil)\/?$/u.test(path)
    || path.includes("//")
    || path.split("/").some(segment => segment === "." || segment === "..")
  ) invalidPath()

  const upstream = new URL(String(useRuntimeConfig(event).ogImageUpstream)).origin
  let response: Response
  try {
    response = await fetch(`${upstream}${path}`, {
      headers: { accept: "image/jpeg" },
      signal: AbortSignal.timeout(45_000)
    })
  } catch {
    throw createError({ statusCode: 504, statusMessage: "Preview image unavailable" })
  }
  if (response.status === 404) {
    await response.body?.cancel()
    invalidPath()
  }
  if (!response.ok || !response.headers.get("content-type")?.startsWith("image/")) {
    await response.body?.cancel()
    throw createError({ statusCode: 502, statusMessage: "Preview image unavailable" })
  }

  setResponseStatus(event, 200)
  for (const name of forwardedResponseHeaders) {
    const value = response.headers.get(name)
    if (value) setResponseHeader(event, name, value)
  }
  setResponseHeader(event, "x-content-type-options", "nosniff")
  if (event.method === "HEAD") {
    await response.body?.cancel()
    event.node.res.end()
    return
  }
  return new Uint8Array(await response.arrayBuffer())
})
