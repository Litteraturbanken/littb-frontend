import { describe, expect, test } from "vitest"

import {
  boundedParallelism,
  configuredShardCount,
  defaultE2eShardCount,
  shardPorts
} from "../../scripts/test-runner-policy.mjs"

describe("test runner parallelism policy", () => {
  test.each([
    [18, 12, 12],
    [8, 12, 8],
    [1, 12, 1]
  ])("uses %i available workers with cap %i as %i", (available, cap, expected) => {
    expect(boundedParallelism(cap, available)).toBe(expected)
  })

  test.each([0, -1, 1.5, Number.NaN])(
    "rejects invalid available parallelism %s",
    available => {
      expect(() => boundedParallelism(12, available)).toThrow(/positive integer/u)
    }
  )

  test("defaults browser execution to three measured-stable shards", () => {
    expect(configuredShardCount(undefined, 18)).toBe(3)
    expect(configuredShardCount(undefined, 2)).toBe(2)
  })

  test.each(["", "0", "-1", "1.5", "many"])(
    "rejects invalid shard override %j",
    raw => {
      expect(() => configuredShardCount(raw, 18)).toThrow(/positive integer/u)
    }
  )

  test("honors a positive shard override without exceeding available parallelism", () => {
    expect(configuredShardCount("6", 18)).toBe(6)
    expect(configuredShardCount("20", 18)).toBe(18)
  })

  test("sizes E2E shards from cores and collected tests", () => {
    expect(defaultE2eShardCount(1_251, 18)).toBe(6)
    expect(defaultE2eShardCount(1_251, 64)).toBe(6)
    expect(defaultE2eShardCount(1_251, 8)).toBe(2)
    expect(defaultE2eShardCount(1_251, 2)).toBe(1)
    expect(defaultE2eShardCount(45, 18)).toBe(3)
    expect(defaultE2eShardCount(9, 18)).toBe(1)
    expect(defaultE2eShardCount(0, 18)).toBe(1)
    expect(() => defaultE2eShardCount(-1, 18)).toThrow(/non-negative integer/u)
  })

  test("allocates deterministic unique fixture and Nuxt ports", () => {
    expect(shardPorts(0)).toEqual({
      fixturePort: 4100,
      nuxtPort: 3000,
      svenskaEmbedPort: 4102,
      viteServerHmrPort: 24678
    })
    expect(shardPorts(3)).toEqual({
      fixturePort: 4109,
      nuxtPort: 3003,
      svenskaEmbedPort: 4111,
      viteServerHmrPort: 24681
    })
  })

  test("derives the embed port from the fixture base so parallel runs stay apart", () => {
    const first = [0, 1, 2].map(index => shardPorts(index, 4610, 3610))
    const second = [0, 1, 2].map(index => shardPorts(index, 4710, 3710))
    const ports = [...first, ...second].flatMap(({ fixturePort, svenskaEmbedPort }) => [
      fixturePort,
      fixturePort + 1,
      svenskaEmbedPort
    ])
    expect(new Set(ports).size).toBe(ports.length)
  })

  test("honours an explicit embed base", () => {
    expect(shardPorts(2, 4100, 3000, 24_678, 4400).svenskaEmbedPort).toBe(4402)
  })
})
