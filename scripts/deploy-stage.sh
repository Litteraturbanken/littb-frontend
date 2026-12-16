#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$repo_root"

case "${WAIT_FOR_BUILD-}" in
  1)
    ;;
  *)
    echo "WAIT_FOR_BUILD must be explicitly set to 1; staging was not deployed." >&2
    exit 2
    ;;
esac

if [ -n "${STAGE_DEPLOYMENT_LOCK_HELD+x}" ]; then
  echo "STAGE_DEPLOYMENT_LOCK_HELD is not a valid Stage deployment handoff." >&2
  exit 2
fi

validate_positive_integer() {
  local name="$1" default_value="$2" value
  value="${!name-$default_value}"
  if [[ ! "$value" =~ ^[1-9][0-9]*$ ]]; then
    echo "$name must be a positive canonical integer; staging was not deployed." >&2
    exit 2
  fi
  printf -v "$name" '%s' "$value"
  export "$name"
}

validate_positive_integer BUILD_TIMEOUT_SECONDS 1800
validate_positive_integer STAGE_HEALTH_TIMEOUT_SECONDS 600
validate_positive_integer STAGE_HEALTH_POLL_SECONDS 2
validate_positive_integer BUILD_POLL_SECONDS 2

# The one entry point for a frontend Stage deployment. Run it from any checkout:
#
#   WAIT_FOR_BUILD=1 scripts/deploy-stage.sh            # deploy origin/stage
#   WAIT_FOR_BUILD=1 scripts/deploy-stage.sh --resume   # finish an interrupted one
#   WAIT_FOR_BUILD=1 scripts/deploy-stage.sh --supersede  # replace a stuck one
#
# SKIP_LIVE_TESTS=1 skips the live browser tests (yarn test:e2e:nuxt-live)
# after the rollout. The rollout health, identity endpoint, public-resource
# check and the guarded receipt still run, so the release is recorded as
# usual. Use it for quick iteration on Stage and run the live tests later.
#
# --supersede deploys the current origin/stage over a pending release whose
# job is live but which cannot finish (for example because its own frozen
# live checks no longer pass). The new release checks that the pending
# release is exactly what runs, descends from it, verifies itself, and
# records the manifest straight from its last recorded state. The superseded
# journal is archived as .stage-receipts/frontend-superseded-<sha>.json.
#
# It never deploys or records from a developer checkout. It clones exactly
# origin/stage and lb-infra origin/master into a release workspace, holds the
# shared frontend lock of the operator's lb-infra checkout, and runs this same
# script from the clone (the release step below, marked by
# LB_STAGE_RELEASE_WORKSPACE). Uncommitted work in either checkout is ignored.
if [ -z "${LB_STAGE_RELEASE_WORKSPACE-}" ]; then
  release_fail() {
    echo "$1; staging was not deployed." >&2
    exit 2
  }
  command -v uv >/dev/null || release_fail "uv is required to run the lb-infra Stage tooling"
  caller_root="$(cd "$(dirname "$0")/.." && pwd)"
  caller_common="$(git -C "$caller_root" rev-parse --path-format=absolute --git-common-dir)"
  primary_root="$(dirname "$caller_common")"
  infra_home="${LB_INFRA_DIR:-$(dirname "$primary_root")/lb-infra}"
  [ -d "$infra_home/.git" ] || release_fail "lb-infra checkout not found at $infra_home (set LB_INFRA_DIR)"
  infra_home="$(cd "$infra_home" && pwd)"
  release_root="${LB_STAGE_RELEASE_ROOT:-$HOME/.cache/lb-stage-releases/frontend}"
  receipt_archive="$primary_root/.stage-receipts"
  mkdir -p "$release_root" "$receipt_archive"

  pending_workspaces=()
  for journal in "$release_root"/*/littb/.stage-receipts/frontend-pending.json; do
    [ -e "$journal" ] && pending_workspaces+=("${journal%/littb/.stage-receipts/frontend-pending.json}")
  done
  [ ! -e "$receipt_archive/frontend-pending.json" ] \
    || release_fail "A release journal is pending in $receipt_archive; resume it in the checkout that started it"

  supersede_journal=""
  if [ "${1:-}" = "--supersede" ]; then
    [ "$#" -eq 1 ] || release_fail "--supersede takes no other arguments"
    [ "${#pending_workspaces[@]}" -eq 1 ] \
      || release_fail "Expected exactly one pending release under $release_root to supersede, found ${#pending_workspaces[@]}"
    supersede_journal="${pending_workspaces[0]}/littb/.stage-receipts/frontend-pending.json"
    echo "Superseding the pending Stage release in ${pending_workspaces[0]}"
    set --
    pending_workspaces=()
  fi

  if [ "${1:-}" = "--resume" ]; then
    [ "$#" -eq 1 ] || release_fail "--resume takes no other arguments"
    [ "${#pending_workspaces[@]}" -eq 1 ] \
      || release_fail "Expected exactly one pending release under $release_root, found ${#pending_workspaces[@]}"
    workspace="${pending_workspaces[0]}"
    echo "Resuming the Stage release in $workspace"
  else
    [ "${#pending_workspaces[@]}" -eq 0 ] \
      || release_fail "A pending release is retained in ${pending_workspaces[0]}; run scripts/deploy-stage.sh --resume first (or --supersede if it can no longer finish)"
    [ "$#" -le 1 ] || release_fail "Pass at most one Git ref, which must be the current origin/stage"
    littb_url="$(git -C "$caller_root" remote get-url origin)"
    infra_url="$(git -C "$infra_home" remote get-url origin)"
    candidate="$(git ls-remote "$littb_url" refs/heads/stage | awk '{print $1}')"
    infra_sha="$(git ls-remote "$infra_url" refs/heads/master | awk '{print $1}')"
    [[ "$candidate" =~ ^[0-9a-f]{40}$ ]] || release_fail "Could not read origin/stage"
    [[ "$infra_sha" =~ ^[0-9a-f]{40}$ ]] || release_fail "Could not read lb-infra origin/master"
    if [ "$#" -eq 1 ]; then
      requested="$(git -C "$caller_root" rev-parse --verify --quiet "$1^{commit}" || true)"
      [ "$requested" = "$candidate" ] \
        || release_fail "Requested ref $1 is not the current origin/stage $candidate"
    fi
    workspace="$release_root/$(date -u +%Y%m%dT%H%M%SZ)-${candidate:0:12}"
    mkdir "$workspace"
    echo "Release workspace: $workspace"
    git clone --quiet --single-branch --branch stage --reference-if-able "$primary_root" \
      "$littb_url" "$workspace/littb"
    git clone --quiet --single-branch --branch master --reference-if-able "$infra_home" \
      "$infra_url" "$workspace/lb-infra"
    [ "$(git -C "$workspace/littb" rev-parse HEAD)" = "$candidate" ] \
      || release_fail "origin/stage moved while cloning"
    [ "$(git -C "$workspace/lb-infra" rev-parse HEAD)" = "$infra_sha" ] \
      || release_fail "lb-infra origin/master moved while cloning"
    (cd "$workspace/littb" && yarn install --frozen-lockfile --ignore-scripts --non-interactive --silent)
  fi

  python_version="$(tr -d '[:space:]' <"$workspace/lb-infra/.python-version")"
  set +e
  LB_STAGE_RELEASE_WORKSPACE="$workspace" LB_INFRA_REPOSITORY="$workspace/lb-infra" \
    LB_STAGE_SUPERSEDE_JOURNAL="$supersede_journal" \
    uv run --quiet --no-project --python "$python_version" --with pyyaml \
    python3 - "$infra_home" "$workspace" "$@" <<'PY'
import os
from pathlib import Path
import subprocess
import sys

infra_home, workspace = Path(sys.argv[1]), Path(sys.argv[2])
sys.path.insert(0, str(workspace / "lb-infra"))
from scripts.stage_guard import StageDeploymentLock, StageGuardError

try:
    with StageDeploymentLock.acquire("lb-frontend-stage", repository=infra_home):
        completed = subprocess.run(
            [str(workspace / "littb/scripts/deploy-stage.sh"), *sys.argv[3:]],
            cwd=workspace / "littb",
            check=False,
        )
except (OSError, StageGuardError) as error:
    raise SystemExit(f"Cannot acquire Stage deployment lock: {error}") from None
raise SystemExit(completed.returncode)
PY
  release_status=$?
  set -e
  if [ "$release_status" -ne 0 ]; then
    if [ -e "$workspace/littb/.stage-receipts/frontend-pending.json" ]; then
      echo "Release journal retained in $workspace. Retry with: WAIT_FOR_BUILD=1 scripts/deploy-stage.sh --resume" >&2
    else
      echo "Release workspace retained for inspection: $workspace" >&2
    fi
    exit "$release_status"
  fi
  cp -p "$workspace"/littb/.stage-receipts/frontend-*.json "$receipt_archive"/
  rm -rf "$workspace"
  # Releases superseded by this one (or by an earlier, since finished one).
  for superseded in "$release_root"/*/littb/.stage-receipts/frontend-superseded.json; do
    [ -e "$superseded" ] || continue
    superseded_workspace="${superseded%/littb/.stage-receipts/frontend-superseded.json}"
    [ ! -e "$superseded_workspace/littb/.stage-receipts/frontend-pending.json" ] || continue
    superseded_sha="$(git -C "$superseded_workspace/littb" rev-parse HEAD)"
    cp -p "$superseded" "$receipt_archive/frontend-superseded-$superseded_sha.json"
    rm -rf "$superseded_workspace"
    echo "Superseded release $superseded_sha archived in $receipt_archive"
  done
  echo "Receipt archived in $receipt_archive; release workspace removed."
  exit 0
fi

: "${LB_INFRA_REPOSITORY:?set by the release workspace step}"

if [ "${1:-}" = "--stage-lock-child" ]; then
  shift
  if [ "${LB_STAGE_LOCK_PARENT_PID:-}" != "$PPID" ]; then
    echo "Stage deployment lock handoff parent does not match." >&2
    exit 2
  fi
  python3 - "${LB_STAGE_LOCK_FD:-}" "${LB_STAGE_LOCK_PROOF_FD:-}" "$LB_INFRA_REPOSITORY" <<'PY'
import fcntl
import hashlib
import os
from pathlib import Path
import stat
import subprocess
import sys

try:
    lock_fd = int(sys.argv[1])
    proof_fd = int(sys.argv[2])
    infra_repository = Path(sys.argv[3]).resolve()
    common = subprocess.run(
        ["git", "rev-parse", "--path-format=absolute", "--git-common-dir"],
        cwd=infra_repository,
        capture_output=True,
        check=False,
        text=True,
    )
    if common.returncode != 0 or not common.stdout.strip():
        raise OSError("Git common directory is unavailable")
    expected = Path(common.stdout.strip()) / (
        ".stage-deployment-"
        + hashlib.sha256(b"lb-frontend-stage").hexdigest()
        + ".lock"
    )
    inherited = os.fstat(lock_fd)
    if not stat.S_ISREG(inherited.st_mode) or inherited.st_nlink != 1:
        raise OSError("inherited lock descriptor is not a safe regular file")
    probe_flags = os.O_RDONLY
    if hasattr(os, "O_NOFOLLOW"):
        probe_flags |= os.O_NOFOLLOW
    probe_fd = os.open(expected, probe_flags)
    try:
        observed = os.fstat(probe_fd)
        if (observed.st_dev, observed.st_ino) != (inherited.st_dev, inherited.st_ino):
            raise OSError("inherited lock descriptor does not identify the frontend lock")
    finally:
        os.close(probe_fd)
    try:
        fcntl.flock(lock_fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        raise OSError("inherited lock descriptor does not carry the parent lock") from None
    proof = os.read(proof_fd, 32)
    if len(proof) != 32 or os.read(proof_fd, 1):
        raise OSError("Stage lock handoff proof is invalid")
except (OSError, ValueError) as error:
    raise SystemExit(f"Stage deployment lock handoff failed: {error}") from None
PY
  lock_fd="${LB_STAGE_LOCK_FD:-}"
  proof_fd="${LB_STAGE_LOCK_PROOF_FD:-}"
  case "$lock_fd:$proof_fd" in
    *[!0-9:]*|:*|*:)
      echo "Stage deployment lock handoff descriptors are invalid." >&2
      exit 2
      ;;
  esac
  eval "exec ${lock_fd}<&-"
  eval "exec ${proof_fd}<&-"
  unset LB_STAGE_LOCK_FD LB_STAGE_LOCK_PROOF_FD LB_STAGE_LOCK_PARENT_PID
else
  exec python3 - "$repo_root/scripts/deploy-stage.sh" "$@" <<'PY'
import os
from pathlib import Path
import subprocess
import sys

infra_repository = Path(os.environ["LB_INFRA_REPOSITORY"]).resolve()
if str(infra_repository) not in sys.path:
    sys.path.insert(0, str(infra_repository))

from scripts.stage_guard import StageDeploymentLock, StageGuardError

try:
    with StageDeploymentLock.acquire("lb-frontend-stage", repository=infra_repository) as lock:
        proof_read, proof_write = os.pipe()
        try:
            os.write(proof_write, os.urandom(32))
        finally:
            os.close(proof_write)
        environment = os.environ.copy()
        environment.update({
            "LB_STAGE_LOCK_FD": str(lock.descriptor),
            "LB_STAGE_LOCK_PROOF_FD": str(proof_read),
            "LB_STAGE_LOCK_PARENT_PID": str(os.getpid()),
        })
        try:
            completed = subprocess.run(
                [sys.argv[1], "--stage-lock-child", *sys.argv[2:]],
                check=False,
                env=environment,
                pass_fds=(lock.descriptor, proof_read),
            )
        finally:
            os.close(proof_read)
except (OSError, StageGuardError) as error:
    raise SystemExit(f"Cannot acquire Stage deployment lock: {error}") from None

raise SystemExit(completed.returncode)
PY
fi

requested_ref="${1:-HEAD}"

stage_tmpdir="${TMPDIR:-/tmp}"
stage_tmpdir="${stage_tmpdir%/}"
lease_file="$(mktemp "${stage_tmpdir}/lb-stage-frontend-lease.XXXXXX")"
recheck_file="$(mktemp "${stage_tmpdir}/lb-stage-frontend-recheck.XXXXXX")"
deployment_file="$(mktemp "${stage_tmpdir}/lb-stage-frontend-deployment.XXXXXX")"
jobspec_file="$(mktemp "${stage_tmpdir}/lb-stage-frontend-jobspec.XXXXXX")"
builder_jobspec_file="$(mktemp "${stage_tmpdir}/lb-stage-frontend-builder.XXXXXX")"
stage_job_file="$(mktemp "${stage_tmpdir}/lb-stage-frontend-job.XXXXXX")"
stage_allocations_file="$(mktemp "${stage_tmpdir}/lb-stage-frontend-allocations.XXXXXX")"
trap '[ ! -e "$repo_root/.stage-receipts/frontend-pending.json" ] || echo "Release journal retained. Retry with: WAIT_FOR_BUILD=1 scripts/deploy-stage.sh --resume" >&2; rm -f "$lease_file" "$recheck_file" "$deployment_file" "$jobspec_file" "$stage_job_file" "$stage_allocations_file" "$builder_jobspec_file" ${superseded_baseline_file:+"$superseded_baseline_file"}' EXIT

stage_cli=(python3 "$LB_INFRA_REPOSITORY/scripts/stage.py")
release_cli=(python3 "$repo_root/scripts/stage-release.py")
# Set by the workspace step for --supersede: the pending journal to replace.
superseded_baseline_file=""
preflight_supersede=()
prepare_supersede=()
if [ "$requested_ref" = "--resume" ]; then
  record_command="$("${release_cli[@]}" validate "$repo_root" "$LB_INFRA_REPOSITORY" "$lease_file" "$deployment_file")"
  read -r git_sha image_digest immutable_image_ref <<EOF
$(python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); print(d["source"]["git_sha"], d["image"]["digest"], d["image"]["reference"])' "$deployment_file")
EOF
else
if [ -e "$repo_root/.stage-receipts/frontend-pending.json" ]; then
  echo "Pending Stage release retained; run this command with --resume before starting another deployment." >&2
  exit 2
fi
requested_git_sha="$(git rev-parse --verify "${requested_ref}^{commit}")"
if [ -n "${LB_STAGE_SUPERSEDE_JOURNAL:-}" ]; then
  superseded_baseline_file="$(mktemp "${stage_tmpdir}/lb-stage-frontend-superseded.XXXXXX")"
  "${release_cli[@]}" supersede-baseline "$repo_root" "$LB_INFRA_REPOSITORY" "$LB_STAGE_SUPERSEDE_JOURNAL" "$superseded_baseline_file"
  preflight_supersede=(--supersede-deployment "$superseded_baseline_file")
  prepare_supersede=("$superseded_baseline_file" "$LB_STAGE_SUPERSEDE_JOURNAL")
fi
"${stage_cli[@]}" preflight frontend --source-repository "$repo_root" ${preflight_supersede[@]+"${preflight_supersede[@]}"} >"$lease_file"
git_sha="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["candidate_sha"])' "$lease_file")"

if [ "$requested_git_sha" != "$git_sha" ]; then
  echo "Requested ref $requested_ref does not match the guarded origin/stage candidate $git_sha." >&2
  exit 2
fi

git show "$git_sha:jobs/lb-frontend-stage.nomad" >"$jobspec_file"
jobspec_blob_sha256="$(shasum -a 256 "$jobspec_file" | awk '{print $1}')"
if [[ ! "$jobspec_blob_sha256" =~ ^[0-9a-f]{64}$ ]]; then
  echo "Committed Stage jobspec did not produce a lowercase SHA-256; staging was not deployed." >&2
  exit 1
fi

recheck_lease() {
  local boundary="$1"
  "${stage_cli[@]}" preflight frontend --source-repository "$repo_root" ${preflight_supersede[@]+"${preflight_supersede[@]}"} >"$recheck_file"
  if ! cmp -s "$lease_file" "$recheck_file"; then
    echo "Stage lease changed $boundary; staging was not deployed." >&2
    exit 1
  fi
}

wait_for_healthy_stage_allocations() {
  local timeout_seconds poll_seconds deadline allocation_state
  timeout_seconds="${STAGE_HEALTH_TIMEOUT_SECONDS:-600}"
  poll_seconds="${STAGE_HEALTH_POLL_SECONDS:-2}"
  deadline=$((SECONDS + timeout_seconds))

  while [ "$SECONDS" -lt "$deadline" ]; do
    nomad job inspect -json lb-frontend-stage >"$stage_job_file"
    nomad job allocs -json lb-frontend-stage >"$stage_allocations_file"
    allocation_state="$(python3 - "$stage_job_file" "$stage_allocations_file" <<'PY'
import json
import sys

job = json.load(open(sys.argv[1]))
allocations = json.load(open(sys.argv[2]))
version = job.get("Version")
groups = job.get("TaskGroups")
if not isinstance(version, int) or not isinstance(groups, list):
    print("failed")
    raise SystemExit()
expected = sum(
    group.get("Count", 0)
    for group in groups
    if isinstance(group, dict) and group.get("Name") == "frontend"
    and isinstance(group.get("Count"), int)
)
active = [
    allocation for allocation in allocations
    if isinstance(allocation, dict)
    and allocation.get("TaskGroup") == "frontend"
    and allocation.get("JobVersion") == version
    and allocation.get("DesiredStatus") == "run"
]
if any(allocation.get("ClientStatus") == "failed" for allocation in active):
    print("failed")
elif len(active) == expected and expected > 0 and all(
    allocation.get("ClientStatus") == "running"
    and isinstance(allocation.get("DeploymentStatus"), dict)
    and allocation["DeploymentStatus"].get("Healthy") is True
    and allocation["DeploymentStatus"].get("Canary") is False
    for allocation in active
):
    print("healthy")
else:
    print("pending")
PY
)"
    case "$allocation_state" in
      healthy)
        return
        ;;
      failed)
        echo "Current Stage frontend allocations are unhealthy; staging was not recorded." >&2
        exit 1
        ;;
      pending)
        sleep "$poll_seconds"
        ;;
      *)
        echo "Could not determine current Stage frontend allocation health; staging was not recorded." >&2
        exit 1
        ;;
    esac
  done

  echo "Timed out waiting for healthy current Stage frontend allocations; staging was not recorded." >&2
  exit 2
}

git_url="${GIT_URL:-https://github.com/Litteraturbanken/littb-frontend.git}"
registry_host="${REGISTRY_HOST:-registry.service.consul:5000}"
image_name="${IMAGE_NAME:-lb-frontend}"
builder_job="${BUILDER_JOB:-lb-frontend-stage-builder}"
image_ref="${registry_host}/${image_name}:${git_sha}"

resolve_registry_digest() {
  RESOLVE_IMAGE_REF="$1" \
  RESOLVE_REGISTRY_SCHEME="${REGISTRY_SCHEME:-http}" \
  python3 - <<'PY'
import os
import re
import urllib.error
import urllib.parse
import urllib.request


class RegistryDigestError(Exception):
    pass


def authority(url):
    parts = urllib.parse.urlsplit(url)
    if parts.scheme not in {"http", "https"}:
        raise RegistryDigestError("registry URL must use HTTP or HTTPS")
    if parts.username is not None or parts.password is not None:
        raise RegistryDigestError("registry credentials are not accepted in the image reference")
    if not parts.hostname:
        raise RegistryDigestError("registry authority is missing")
    try:
        port = parts.port
    except ValueError as error:
        raise RegistryDigestError("registry port is invalid") from error
    return parts.hostname.lower(), port or (443 if parts.scheme == "https" else 80)


class SameAuthorityRedirectHandler(urllib.request.HTTPRedirectHandler):
    def __init__(self, expected_authority, expected_scheme):
        super().__init__()
        self.expected_authority = expected_authority
        self.expected_scheme = expected_scheme

    def redirect_request(self, request, file_pointer, code, message, headers, new_url):
        parts = urllib.parse.urlsplit(new_url)
        if authority(new_url) != self.expected_authority:
            raise RegistryDigestError("registry redirect changed authority")
        if parts.scheme != self.expected_scheme:
            raise RegistryDigestError("registry redirect changed scheme")
        redirected = super().redirect_request(
            request, file_pointer, code, message, headers, new_url
        )
        redirected.method = request.get_method()
        return redirected


def resolve():
    image_ref = os.environ["RESOLVE_IMAGE_REF"]
    scheme = os.environ["RESOLVE_REGISTRY_SCHEME"]
    if scheme not in {"http", "https"}:
        raise RegistryDigestError("REGISTRY_SCHEME must be http or https")
    if "@" in image_ref:
        raise RegistryDigestError("registry image reference must use a tag")

    registry, separator, repository_tag = image_ref.partition("/")
    repository, tag_separator, tag = repository_tag.rpartition(":")
    if not separator or not repository or not tag_separator or not tag:
        raise RegistryDigestError("registry image reference must include repository and tag")
    if not re.fullmatch(r"[0-9a-f]{40}", tag):
        raise RegistryDigestError("registry image tag must be a lowercase Git SHA")
    if not re.fullmatch(
        r"[a-z0-9]+(?:[._-][a-z0-9]+)*(?:/[a-z0-9]+(?:[._-][a-z0-9]+)*)*",
        repository,
    ):
        raise RegistryDigestError("registry repository is invalid")

    base_url = f"{scheme}://{registry}"
    parts = urllib.parse.urlsplit(base_url)
    expected_authority = authority(base_url)
    if parts.path or parts.query or parts.fragment:
        raise RegistryDigestError("registry authority is invalid")

    manifest_url = (
        f"{base_url}/v2/{urllib.parse.quote(repository, safe='/')}"
        f"/manifests/{urllib.parse.quote(tag, safe='')}"
    )
    request = urllib.request.Request(
        manifest_url,
        headers={
            "Accept": ", ".join((
                "application/vnd.oci.image.manifest.v1+json",
                "application/vnd.oci.image.index.v1+json",
                "application/vnd.docker.distribution.manifest.v2+json",
                "application/vnd.docker.distribution.manifest.list.v2+json",
            )),
        },
        method="HEAD",
    )
    opener = urllib.request.build_opener(
        SameAuthorityRedirectHandler(expected_authority, scheme)
    )
    try:
        with opener.open(request, timeout=30) as response:
            if authority(response.geturl()) != expected_authority:
                raise RegistryDigestError("registry response changed authority")
            digest = response.headers.get("Docker-Content-Digest")
    except RegistryDigestError:
        raise
    except urllib.error.HTTPError as error:
        if error.code in {401, 403}:
            raise RegistryDigestError("registry authentication failed") from None
        raise RegistryDigestError(
            f"registry digest request failed with HTTP {error.code}"
        ) from None
    except (OSError, urllib.error.URLError):
        raise RegistryDigestError("registry digest request failed") from None

    if digest is None:
        raise RegistryDigestError("registry response is missing Docker-Content-Digest")
    if not re.fullmatch(r"sha256:[0-9a-f]{64}", digest):
        raise RegistryDigestError("registry returned a malformed Docker-Content-Digest")
    print(digest)


try:
    resolve()
except RegistryDigestError as error:
    raise SystemExit(f"Cannot resolve registry digest: {error}") from None
except Exception:
    raise SystemExit("Cannot resolve registry digest: registry request failed") from None
PY
}

# Register only the dedicated Stage builder from the guarded source commit.
# Other releases continue using the shared multi-architecture builder.
if [ "$builder_job" = "lb-frontend-stage-builder" ]; then
  git show "$git_sha:jobs/lb-frontend-stage-builder.nomad" >"$builder_jobspec_file"
  nomad job validate "$builder_jobspec_file"
  builder_plan_status=0
  nomad job plan -no-color "$builder_jobspec_file" || builder_plan_status=$?
  if [ "$builder_plan_status" -ne 0 ] && [ "$builder_plan_status" -ne 1 ]; then
    exit "$builder_plan_status"
  fi
  nomad job run -detach "$builder_jobspec_file"
fi

build_started=$SECONDS
echo "Stage build started (builder=$builder_job)"
dispatch_output="$(
  DISPATCH_BUILDER_JOB="$builder_job" \
  DISPATCH_GIT_URL="$git_url" \
  DISPATCH_GIT_REF="$git_sha" \
  DISPATCH_IMAGE="$image_name" \
  DISPATCH_TAG="$git_sha" \
  DISPATCH_REGISTRY_HOST="$registry_host" \
  python3 - <<'PY'
import json
import os
import urllib.request

base = os.environ.get("NOMAD_ADDR", "http://127.0.0.1:4646").rstrip("/")
builder_job = os.environ["DISPATCH_BUILDER_JOB"]
git_sha = os.environ["DISPATCH_GIT_REF"]

payload = {
    "Meta": {
        "GIT_URL": os.environ["DISPATCH_GIT_URL"],
        "GIT_REF": git_sha,
        "CONTEXT_DIR": "nuxt",
        "IMAGE": os.environ["DISPATCH_IMAGE"],
        "TAG": git_sha,
        "BUILD_ARGS": f"NUXT_BUILD_ID={git_sha}",
        "REGISTRY_HOST": os.environ["DISPATCH_REGISTRY_HOST"],
        "PUSH_GHCR": "false",
    },
    "IdempotencyToken": f"lb-frontend-stage-{git_sha}",
}

headers = {"Content-Type": "application/json"}
nomad_token = os.environ.get("NOMAD_TOKEN")
if nomad_token:
    headers["X-Nomad-Token"] = nomad_token

request = urllib.request.Request(
    f"{base}/v1/job/{builder_job}/dispatch",
    data=json.dumps(payload).encode("utf-8"),
    headers=headers,
    method="POST",
)

with urllib.request.urlopen(request, timeout=30) as response:
    print(response.read().decode("utf-8"))
PY
)"
printf '%s\n' "$dispatch_output"

dispatch_id="$(
  printf '%s\n' "$dispatch_output" | python3 -c 'import json, sys; print(json.load(sys.stdin)["DispatchedJobID"])'
)"

if [ -z "$dispatch_id" ]; then
  echo "Builder dispatch did not return a job ID; staging was not deployed." >&2
  exit 1
fi

timeout_seconds="${BUILD_TIMEOUT_SECONDS:-1800}"
deadline=$((SECONDS + timeout_seconds))
alloc_state="pending"

while [ "$SECONDS" -lt "$deadline" ]; do
  alloc_state="$(
    nomad job allocs -json "$dispatch_id" | python3 -c '
import json
import sys

allocs = json.load(sys.stdin)
# Nomad retains failed attempts after rescheduling. Only retire an attempt
# when its actual replacement is present in the same task group.
by_id = {alloc.get("ID"): alloc for alloc in allocs if alloc.get("ID")}
allocs = [alloc for alloc in allocs if not (
    alloc.get("NextAllocation") in by_id
    and by_id[alloc["NextAllocation"]].get("TaskGroup") == alloc.get("TaskGroup")
)]
if not allocs:
    print("pending")
elif any(alloc.get("ClientStatus") == "failed" for alloc in allocs):
    print("failed")
elif all(alloc.get("ClientStatus") == "complete" for alloc in allocs):
    print("complete")
else:
    print("running")
'
  )"

  case "$alloc_state" in
    complete)
      break
      ;;
    failed)
      nomad job status "$dispatch_id" || true
      echo "Image build failed for requested staging image" >&2
      exit 1
      ;;
    *)
      sleep "$BUILD_POLL_SECONDS"
      ;;
  esac
done

if [ "$alloc_state" != "complete" ]; then
  nomad job status "$dispatch_id" || true
  echo "Timed out waiting for image build: $dispatch_id" >&2
  exit 1
fi

echo "Stage image build completed in $((SECONDS - build_started))s"
rollout_started=$SECONDS
image_digest="$(resolve_registry_digest "$image_ref")"
immutable_image_ref="${registry_host}/${image_name}@${image_digest}"
nomad_identity_vars=(
  -var "image=$immutable_image_ref"
  -var "image_digest=$image_digest"
  -var "git_sha=$git_sha"
  -var "jobspec_blob_sha256=$jobspec_blob_sha256"
)

recheck_lease "before Nomad planning"
nomad job validate "${nomad_identity_vars[@]}" "$jobspec_file"

set +e
plan_output="$(nomad job plan -no-color "${nomad_identity_vars[@]}" "$jobspec_file")"
plan_status=$?
set -e
printf '%s\n' "$plan_output"

case "$plan_status" in
  0|1)
    ;;
  *)
    echo "Nomad plan failed with exit status $plan_status; staging was not deployed." >&2
    exit 1
    ;;
esac

plan_modify_index_count="$(
  printf '%s\n' "$plan_output" |
    LC_ALL=C awk '
      {
        line = $0
        label = "Job Modify Index:"
        while ((position = index(line, label)) != 0) {
          count += 1
          line = substr(line, position + length(label))
        }
      }
      END { print count + 0 }
    '
)"
if [ "$plan_modify_index_count" -ne 1 ]; then
  echo "Nomad plan did not report exactly one Job Modify Index; staging was not deployed." >&2
  exit 1
fi

plan_modify_index="$(
  printf '%s\n' "$plan_output" |
    LC_ALL=C sed -n 's/^[[:space:]]*Job Modify Index:[[:space:]]*\([0-9][0-9]*\)[[:space:]]*$/\1/p'
)"
case "$plan_modify_index" in
  ""|*[!0-9]*)
    echo "Nomad plan reported an invalid Job Modify Index; staging was not deployed." >&2
    exit 1
    ;;
esac

recheck_lease "before Nomad registration"
"${release_cli[@]}" prepare "$repo_root" "$LB_INFRA_REPOSITORY" "$lease_file" "$immutable_image_ref" "$image_digest" "$jobspec_blob_sha256" ${prepare_supersede[@]+"${prepare_supersede[@]}"}
nomad run -check-index "$plan_modify_index" -detach "${nomad_identity_vars[@]}" "$jobspec_file"

wait_for_healthy_stage_allocations
echo "Stage rollout ready in $((SECONDS - rollout_started))s"
record_command="$("${release_cli[@]}" validate "$repo_root" "$LB_INFRA_REPOSITORY" "$lease_file" "$deployment_file")"
fi

verification_started=$SECONDS
PUBLIC_RESOURCE_ORIGIN=https://stage.litteraturbanken.se node "$repo_root/nuxt/scripts/verify-public-resource.mjs"
if [ "${SKIP_LIVE_TESTS:-0}" = "1" ]; then
  echo "SKIP_LIVE_TESTS=1: skipped the live browser tests against Stage (run them later with LITTB_NUXT_LIVE_ORIGIN=https://stage.litteraturbanken.se yarn test:e2e:nuxt-live)"
else
  (
    cd "$repo_root"
    LITTB_EXPECTED_GIT_SHA="$git_sha" \
    LITTB_EXPECTED_IMAGE_DIGEST="$image_digest" \
    LITTB_NUXT_LIVE_ORIGIN=https://stage.litteraturbanken.se \
      yarn test:e2e:nuxt-live
  )
  echo "Stage browser verification completed in $((SECONDS - verification_started))s"
fi

record_command="$("${release_cli[@]}" validate "$repo_root" "$LB_INFRA_REPOSITORY" "$lease_file" "$deployment_file")"
receipt_file="$repo_root/.stage-receipts/frontend-$git_sha.json"
"${stage_cli[@]}" capture frontend \
  --lease "$lease_file" \
  --deployment "$deployment_file" \
  --source-repository "$repo_root" \
  --receipt "$receipt_file"

set +e
if [ "$record_command" = "retry-push" ]; then
  record_output="$("${release_cli[@]}" publish "$repo_root" "$LB_INFRA_REPOSITORY")"
  record_status=$?
else
  record_output="$("${stage_cli[@]}" record frontend --receipt "$receipt_file" --infra-repository "$LB_INFRA_REPOSITORY")"
  record_status=$?
fi
set -e
if [ "$record_status" -ne 0 ]; then
  echo "Stage frontend is live but its receipt was not recorded. Retained receipt: $receipt_file" >&2
  exit "$record_status"
fi

"${release_cli[@]}" finish "$repo_root" "$LB_INFRA_REPOSITORY"
echo
echo "Deployed lb-frontend-stage from git_sha=$git_sha"
echo "Image: $immutable_image_ref"
echo "Receipt: $receipt_file"
echo "Manifest commit: $record_output"
echo "Route: https://stage.litteraturbanken.se/"

echo "Stage deployment completed in ${SECONDS}s"
