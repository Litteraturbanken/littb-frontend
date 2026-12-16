import { join } from "node:path"

import { describe, expect, test, vi } from "vitest"

import {
  createSharedNuxtTypePreparation,
  createShardPlan,
  normalizeColorEnvironment,
  superviseShardPlans,
  terminateOwnedWebServers,
  terminateProcessTree
} from "../../scripts/run-playwright-shards.mjs"

function deferredChild() {
  let settle!: (code: number) => void
  const completion = new Promise<number>(resolve => {
    settle = resolve
  })
  const terminate = vi.fn(() => settle(143))
  return { completion, settle, terminate }
}

describe("isolated Playwright shard runner", () => {
  test("drops NO_COLOR before Playwright enables colored child output", () => {
    expect(normalizeColorEnvironment({
      NO_COLOR: "1",
      HOME: "/tmp/home"
    })).toEqual({
      HOME: "/tmp/home"
    })
  })

  test("prepares the shared root Nuxt types before isolated shard builds", () => {
    const preparation = createSharedNuxtTypePreparation({
      cwd: "/repo/nuxt",
      environment: {
        HOME: "/tmp/home",
        NUXT_BUILD_DIR: "/tmp/stale-shard"
      },
      nuxtCli: "/repo/nuxt/node_modules/nuxt/bin/nuxt.mjs"
    })

    expect(preparation).toEqual({
      command: process.execPath,
      args: ["/repo/nuxt/node_modules/nuxt/bin/nuxt.mjs", "prepare"],
      cwd: "/repo/nuxt",
      env: { HOME: "/tmp/home" }
    })
  })

  test("plans one-worker shards with unique ports and directories", () => {
    const runRoot = "/tmp/littb-playwright/run-1"
    const artifactRoot = "/repo/test-results/playwright-shards/run-1"
    const plans = createShardPlan({
      projects: ["ssr"],
      passthrough: ["--grep", "robots"],
      shardCount: 2,
      fixtureBase: 4200,
      nuxtBase: 3100,
      svenskaEmbedBase: 4400,
      runRoot,
      artifactRoot,
      playwrightCli: "/repo/node_modules/@playwright/test/cli.js"
    })

    expect(plans).toHaveLength(2)
    expect(plans[0]).toMatchObject({
      command: process.execPath,
      args: expect.arrayContaining([
        "/repo/node_modules/@playwright/test/cli.js",
        "test",
        "--project=ssr",
        "--workers=1",
        "--fail-on-flaky-tests",
        "--pass-with-no-tests",
        "--shard=1/2",
        "--grep",
        "robots"
      ]),
      env: expect.objectContaining({
        LBAPI_FIXTURE_PORT: "4200",
        LITTB_NUXT_TEST_PORT: "3100",
        LITTB_SVENSKA_EMBED_PORT: "4400",
        LITTB_DISABLE_VITE_HMR: "1",
        LITTB_PLAYWRIGHT_RETRIES: "1",
        LITTB_VITE_CACHE_DIR: join(runRoot, "shard-1", "vite"),
        LITTB_VITE_SERVER_HMR_PORT: "24678",
        NUXT_IGNORE_LOCK: "1",
        LITTB_FIXTURE_PID_FILE: join(runRoot, "shard-1", "fixture.pid"),
        LITTB_NUXT_PID_FILE: join(runRoot, "shard-1", "nuxt.pid"),
        NUXT_BUILD_DIR: join(runRoot, "shard-1", "nuxt"),
        PLAYWRIGHT_OUTPUT_DIR: join(artifactRoot, "shard-1")
      })
    })
    expect(plans[1]?.args).toContain("--shard=2/2")
    expect(plans[1]?.env).toMatchObject({
      LBAPI_FIXTURE_PORT: "4203",
      LITTB_NUXT_TEST_PORT: "3101",
      LITTB_SVENSKA_EMBED_PORT: "4401",
      LITTB_DISABLE_VITE_HMR: "1",
      LITTB_PLAYWRIGHT_RETRIES: "1",
      LITTB_VITE_CACHE_DIR: join(runRoot, "shard-2", "vite"),
      LITTB_VITE_SERVER_HMR_PORT: "24679",
      LITTB_FIXTURE_PID_FILE: join(runRoot, "shard-2", "fixture.pid"),
      LITTB_NUXT_PID_FILE: join(runRoot, "shard-2", "nuxt.pid"),
      NUXT_BUILD_DIR: join(runRoot, "shard-2", "nuxt"),
      PLAYWRIGHT_OUTPUT_DIR: join(artifactRoot, "shard-2")
    })
  })

  test("keeps normal dev HMR for a single serial lane", () => {
    const [plan] = createShardPlan({
      projects: ["ssr"],
      passthrough: [],
      shardCount: 1,
      fixtureBase: 4200,
      nuxtBase: 3100,
      runRoot: "/tmp/littb-playwright/run-serial",
      playwrightCli: "/repo/node_modules/@playwright/test/cli.js"
    })

    expect(plan?.env).toMatchObject({
      LITTB_DISABLE_VITE_HMR: "0",
      LITTB_PLAYWRIGHT_RETRIES: "0",
      LITTB_VITE_SERVER_HMR_PORT: "0"
    })
    expect(plan?.args).not.toContain("--fail-on-flaky-tests")
    expect(plan?.args).not.toContain("--pass-with-no-tests")
  })

  test("terminates the whole POSIX shard process group", () => {
    const kill = vi.fn()
    const child = { pid: 1234, killed: false, kill: vi.fn() }

    terminateProcessTree(child, "darwin", kill)

    expect(kill).toHaveBeenCalledWith(-1234, "SIGTERM")
    expect(child.kill).not.toHaveBeenCalled()
  })

  test("falls back to the direct child on Windows", () => {
    const kill = vi.fn()
    const child = { pid: 1234, killed: false, kill: vi.fn() }

    terminateProcessTree(child, "win32", kill)

    expect(child.kill).toHaveBeenCalledWith("SIGTERM")
    expect(kill).not.toHaveBeenCalled()
  })

  test("tolerates a shard process group that exited before termination", () => {
    const error = Object.assign(new Error("group no longer owned"), { code: "EPERM" })
    const child = { pid: 1234, killed: false, kill: vi.fn() }

    expect(() => terminateProcessTree(
      child,
      "darwin",
      () => { throw error }
    )).not.toThrow()
    expect(child.kill).toHaveBeenCalledWith("SIGTERM")
  })

  test("terminates owned web-server process groups recorded by each shard", async () => {
    const kill = vi.fn()
    const readPid = vi.fn(async path => path.endsWith("fixture.pid") ? "1234\n" : "5678\n")
    const plans = [{
      env: {
        LITTB_FIXTURE_PID_FILE: "/tmp/run/shard-1/fixture.pid",
        LITTB_NUXT_PID_FILE: "/tmp/run/shard-1/nuxt.pid"
      }
    }]

    const waitForExit = vi.fn(async () => undefined)
    await terminateOwnedWebServers(plans, readPid, kill, "darwin", waitForExit)

    expect(kill).toHaveBeenCalledWith(-1234, "SIGTERM")
    expect(kill).toHaveBeenCalledWith(-5678, "SIGTERM")
    expect(waitForExit).toHaveBeenCalledTimes(2)
  })

  test("does not signal a stale owned-server pid that now belongs elsewhere", async () => {
    const permissionError = Object.assign(new Error("not owned"), { code: "EPERM" })
    const kill = vi.fn(() => { throw permissionError })
    const waitForExit = vi.fn(async () => undefined)
    const plans = [{
      env: {
        LITTB_FIXTURE_PID_FILE: "/tmp/run/shard-1/fixture.pid",
        LITTB_NUXT_PID_FILE: "/tmp/run/shard-1/nuxt.pid"
      }
    }]

    await expect(terminateOwnedWebServers(
      plans,
      async () => "1234\n",
      kill,
      "darwin",
      waitForExit
    )).resolves.toBeUndefined()
    expect(waitForExit).not.toHaveBeenCalled()
  })

  test("waits for every successful shard and cleans the run root", async () => {
    const first = deferredChild()
    const second = deferredChild()
    const cleanup = vi.fn(async () => undefined)
    const result = superviseShardPlans(
      [{ index: 0 }, { index: 1 }],
      plan => plan.index === 0 ? first : second,
      cleanup
    )

    first.settle(0)
    second.settle(0)

    await expect(result).resolves.toBe(0)
    expect(first.terminate).not.toHaveBeenCalled()
    expect(second.terminate).not.toHaveBeenCalled()
    expect(cleanup).toHaveBeenCalledOnce()
    expect(cleanup).toHaveBeenCalledWith(0)
  })

  test("preserves the first failure, terminates siblings, and cleans", async () => {
    const first = deferredChild()
    const second = deferredChild()
    const cleanup = vi.fn(async () => undefined)
    const result = superviseShardPlans(
      [{ index: 0 }, { index: 1 }],
      plan => plan.index === 0 ? first : second,
      cleanup
    )

    second.settle(7)

    await expect(result).resolves.toBe(7)
    expect(first.terminate).toHaveBeenCalledTimes(1)
    expect(second.terminate).not.toHaveBeenCalled()
    expect(cleanup).toHaveBeenCalledOnce()
    expect(cleanup).toHaveBeenCalledWith(7)
  })

  test("lets siblings finish without fail-fast and keeps the first failure", async () => {
    const first = deferredChild()
    const second = deferredChild()
    const cleanup = vi.fn(async () => undefined)
    const result = superviseShardPlans(
      [{ index: 0 }, { index: 1 }],
      plan => plan.index === 0 ? first : second,
      cleanup,
      { failFast: false }
    )

    second.settle(7)
    await Promise.resolve()
    expect(first.terminate).not.toHaveBeenCalled()
    first.settle(3)

    await expect(result).resolves.toBe(7)
    expect(cleanup).toHaveBeenCalledWith(7)
  })
})
