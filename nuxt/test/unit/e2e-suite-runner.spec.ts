import { describe, expect, test } from "vitest"

import {
  collectedTestCount,
  createE2eSuitePhases,
  withShardCount
} from "../../scripts/run-e2e-suite.mjs"

describe("E2E suite lanes", () => {
  test("runs the behavior lane before the visual lane, sharded per test", () => {
    expect(createE2eSuitePhases(["--reporter=line"], {})).toEqual([
      {
        args: [
          "--project=desktop-chromium",
          "--project=mobile-chromium",
          "--project=chromium-typography",
          "--project=firefox-typography",
          "--project=webkit-typography",
          "--project=webkit-authors",
          "--fully-parallel",
          "--reporter=line"
        ],
        env: {
          LITTB_E2E_LANE: "behavior",
          LITTB_PLAYWRIGHT_SHARDS: undefined
        }
      },
      {
        args: [
          "--project=desktop-chromium",
          "--project=mobile-chromium",
          "--project=mobile-home-chromium",
          "--fully-parallel",
          "--reporter=line"
        ],
        env: {
          LITTB_E2E_LANE: "visual",
          LITTB_PLAYWRIGHT_SHARDS: undefined
        }
      }
    ])
  })

  test("sizes unconfigured lanes from the collected test count", () => {
    const [behavior] = createE2eSuitePhases([], {})

    expect(withShardCount(behavior!, 1_251, 18).env.LITTB_PLAYWRIGHT_SHARDS).toBe("6")
    expect(withShardCount(behavior!, 30, 18).env.LITTB_PLAYWRIGHT_SHARDS).toBe("2")
    expect(withShardCount(behavior!, 30, 18).env.LITTB_E2E_LANE).toBe("behavior")
  })

  test("keeps an explicit shard override regardless of test count", () => {
    const [behavior] = createE2eSuitePhases([], { LITTB_E2E_BEHAVIOR_SHARDS: "2" })

    expect(withShardCount(behavior!, 1_251, 18).env.LITTB_PLAYWRIGHT_SHARDS).toBe("2")
  })

  test("honors a global constrained shard override for both lanes", () => {
    const phases = createE2eSuitePhases([], { LITTB_PLAYWRIGHT_SHARDS: "1" })

    expect(phases.map(phase => phase.env.LITTB_PLAYWRIGHT_SHARDS)).toEqual(["1", "1"])
  })

  test("honors independent behavior and visual shard overrides", () => {
    const phases = createE2eSuitePhases([], {
      LITTB_E2E_BEHAVIOR_SHARDS: "4",
      LITTB_E2E_VISUAL_SHARDS: "1"
    })

    expect(phases.map(phase => phase.env.LITTB_PLAYWRIGHT_SHARDS)).toEqual(["4", "1"])
  })

  test("intersects explicit project selections with each lane", () => {
    const phases = createE2eSuitePhases([
      "--project=webkit-typography",
      "--grep",
      "kerning"
    ], {})

    expect(phases).toHaveLength(1)
    expect(phases[0]?.args).toEqual([
      "--project=webkit-typography",
      "--fully-parallel",
      "--grep",
      "kerning"
    ])
    expect(phases[0]?.env.LITTB_E2E_LANE).toBe("behavior")
  })

  test("keeps shared explicit projects in both lanes without duplicating flags", () => {
    const phases = createE2eSuitePhases(["--project=desktop-chromium"], {})

    expect(phases).toHaveLength(2)
    expect(phases.map(phase => phase.args)).toEqual([
      ["--project=desktop-chromium", "--fully-parallel"],
      ["--project=desktop-chromium", "--fully-parallel"]
    ])
  })

  test("parses Playwright list totals and rejects missing summaries", () => {
    expect(collectedTestCount("Listing tests:\nTotal: 1,025 tests in 55 files\n")).toBe(1_025)
    expect(() => collectedTestCount("Listing tests:\n")).toThrow(/collection total/u)
  })
})

describe("E2E component scopes", () => {
  test("limits both lanes to one component's spec files", () => {
    const phases = createE2eSuitePhases(["--component=library", "--reporter=line"], {})

    expect(phases).toHaveLength(2)
    for (const phase of phases) {
      expect(phase.args.slice(-4)).toEqual([
        "--reporter=line",
        "test/e2e/library",
        "test/e2e/shared-pagination",
        "test/e2e/search-responsive-comments"
      ])
      expect(phase.args).not.toContain("--component=library")
    }
  })

  test("combines components without repeating shared specs", () => {
    const phases = createE2eSuitePhases(["--component", "library,text-search"], {})

    expect(phases[0]?.args.filter(argument => argument.startsWith("test/e2e/"))).toEqual([
      "test/e2e/library",
      "test/e2e/shared-pagination",
      "test/e2e/search-responsive-comments",
      "test/e2e/text-search"
    ])
  })

  test("keeps project, grep and component selections together", () => {
    const phases = createE2eSuitePhases([
      "--component=reader",
      "--project=desktop-chromium",
      "-g",
      "Läsfokus"
    ], {})

    expect(phases.map(phase => phase.args)).toEqual([
      ["--project=desktop-chromium", "--fully-parallel", "-g", "Läsfokus", "test/e2e/reader", "test/e2e/editor-reader"],
      ["--project=desktop-chromium", "--fully-parallel", "-g", "Läsfokus", "test/e2e/reader", "test/e2e/editor-reader"]
    ])
  })

  test("rejects an unknown component by name", () => {
    expect(() => createE2eSuitePhases(["--component=biblioteket"], {})).toThrow(
      /Unknown E2E component "biblioteket"\. Known components: library, reader, text-search/u
    )
  })
})
