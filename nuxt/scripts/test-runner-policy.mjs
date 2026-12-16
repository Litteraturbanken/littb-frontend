import { availableParallelism } from "node:os"

function positiveInteger(value, label) {
  if (!Number.isInteger(value) || value < 1) {
    throw new TypeError(`${label} must be a positive integer`)
  }
  return value
}

export function boundedParallelism(cap, available = availableParallelism()) {
  return Math.min(
    positiveInteger(cap, "parallelism cap"),
    positiveInteger(available, "available parallelism")
  )
}

export function configuredShardCount(raw, available = availableParallelism()) {
  const requested = raw === undefined ? 3 : Number(raw)
  return boundedParallelism(
    positiveInteger(requested, "LITTB_PLAYWRIGHT_SHARDS"),
    available
  )
}

// E2E shards each run one Playwright worker against their own Nuxt dev server
// and stateful fixture API, so shards are the unit of browser parallelism. A
// busy shard uses about one core plus a cold Nuxt compile at start, so use a
// third of the cores, at most six, and keep at least about twenty tests per
// shard so short component runs do not pay for idle servers.
const maximumDefaultE2eShards = 6
const minimumTestsPerE2eShard = 20

export function defaultE2eShardCount(testCount, available = availableParallelism()) {
  if (!Number.isInteger(testCount) || testCount < 0) {
    throw new TypeError("test count must be a non-negative integer")
  }
  return Math.max(1, Math.min(
    maximumDefaultE2eShards,
    Math.floor(positiveInteger(available, "available parallelism") / 3),
    Math.ceil(testCount / minimumTestsPerE2eShard)
  ))
}

// The fixture server listens on its port, port + 1 (redirect target) and, by
// default, port + 2 (Svenska embed), so each shard gets a block of three ports
// starting at the fixture base. Deriving the embed port from that block keeps
// parallel runs with different fixture bases apart; an explicit embed base is
// still honoured.
export function shardPorts(
  index,
  fixtureBase = 4100,
  nuxtBase = 3000,
  viteServerHmrBase = 24_678,
  svenskaEmbedBase = undefined
) {
  if (!Number.isInteger(index) || index < 0) {
    throw new TypeError("shard index must be a non-negative integer")
  }
  const fixturePort = positiveInteger(fixtureBase, "fixture port") + (index * 3)
  return {
    fixturePort,
    nuxtPort: positiveInteger(nuxtBase, "Nuxt port") + index,
    svenskaEmbedPort: svenskaEmbedBase === undefined
      ? fixturePort + 2
      : positiveInteger(svenskaEmbedBase, "Svenska embed port") + index,
    viteServerHmrPort: positiveInteger(viteServerHmrBase, "Vite server HMR port") + index
  }
}
