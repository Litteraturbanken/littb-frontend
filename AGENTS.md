# Stage integration

The primary checkout is the reviewed `stage` integration branch. Develop on a
named feature branch in a separate worktree; merge into `stage` only when the
change is ready for Stage review.

Do not run `nomad job run` for Stage. Deploy the frontend only with
`WAIT_FOR_BUILD=1 scripts/deploy-stage.sh` (from any checkout): it deploys
exactly `origin/stage` from a fresh release workspace, so merge to `stage` and
push first. `SKIP_LIVE_TESTS=1` skips the live browser tests after the rollout (the release is still verified for health and identity and recorded); run `yarn test:e2e:nuxt-live` against Stage later. `--resume` finishes an interrupted release. If one reached Nomad
but can never finish (its own frozen live checks no longer pass), push the fix
to `stage` and run `--supersede`: the new release replaces it after checking it
is exactly what runs live. Never rewind `stage` to finish a release.

The branch name does not prove what is live. Read
`~/dev/lb-infra/environments/stage/deployments.yaml` and the component identity
endpoint. A deployment may mutate only its selected component and must preserve
all unrelated live identities.

## Scoped E2E runs

A worktree that changes one component runs only that component's E2E specs,
from `nuxt/`:

    yarn test:e2e:library        # Biblioteket, Hämta e-böcker, shared pager
    yarn test:e2e:reader         # reader, Läsfokus, editor reader
    yarn test:e2e:text-search    # Sök i texterna, shared pager

These run `scripts/run-e2e-suite.mjs --component=<name>`, which accepts the
usual Playwright options too (`--project=desktop-chromium`, `-g "Läsfokus"`)
and several components at once (`--component=library,text-search`). The spec
groups live in `nuxt/scripts/e2e-components.mjs`; add a spec there when it
covers a component but is not named after it.

Each shard runs one worker against its own Nuxt dev server and fixture API,
and tests are spread over shards one by one. The runner picks the shard count
from the CPU count and the number of selected tests (at most six); override it
with `LITTB_PLAYWRIGHT_SHARDS` or `LITTB_E2E_BEHAVIOR_SHARDS` /
`LITTB_E2E_VISUAL_SHARDS`. Runs in parallel worktrees need their own ports:
give each a `LBAPI_FIXTURE_PORT` and `LITTB_NUXT_TEST_PORT` at least 20 apart
(shard N uses fixture ports base + 3N to base + 3N + 2, the last being the
Svenska embed). `LITTB_E2E_KEEP_GOING=1` lets the other shards and the visual
lane finish after a failure, so one run lists every failure.

The full `yarn test:e2e` suite is run once on the combined `stage` merge
before a Stage deploy, not in every feature worktree.
