# Stage integration

The primary checkout is the reviewed `stage` integration branch. Develop on a
named feature branch in a separate worktree; merge into `stage` only when the
change is ready for Stage review.

Do not run `nomad job run` for Stage. Deploy the frontend only with
`WAIT_FOR_BUILD=1 scripts/deploy-stage.sh` (from any checkout): it deploys
exactly `origin/stage` from a fresh release workspace, so merge to `stage` and
push first. `--resume` finishes an interrupted release. If one reached Nomad
but can never finish (its own frozen live checks no longer pass), push the fix
to `stage` and run `--supersede`: the new release replaces it after checking it
is exactly what runs live. Never rewind `stage` to finish a release.

The branch name does not prove what is live. Read
`~/dev/lb-infra/environments/stage/deployments.yaml` and the component identity
endpoint. A deployment may mutate only its selected component and must preserve
all unrelated live identities.
