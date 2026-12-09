#!/usr/bin/env bash
# Build dist/ into a Caddy image, push it to the cluster registry and deploy
# jobs/littb-site-<site>.nomad with the image pinned by digest.
#
#   deploy/site/release.sh live            # litteraturbanken.se (release.sh)
#   deploy/site/release.sh red             # Red (stage.sh)
#   deploy/site/release.sh live --dry-run  # build and push, show the plan only
#
# Builds what is in dist/ now; run the Vite build first (release.sh and
# stage.sh do). Needs podman, NOMAD_ADDR + NOMAD_TOKEN and
# registry.service.consul:5000 (Tailscale).
set -euo pipefail

site="${1:-}"
case "$site" in
  live | red) ;;
  *) echo "Usage: $0 live|red [--dry-run|-n]" >&2; exit 2 ;;
esac
dry_run=0
case "${2:-}" in
  "") ;;
  --dry-run | -n) dry_run=1 ;;
  *) echo "Usage: $0 live|red [--dry-run|-n]" >&2; exit 2 ;;
esac

: "${NOMAD_ADDR:?NOMAD_ADDR must be set}" "${NOMAD_TOKEN:?NOMAD_TOKEN must be set}"

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(cd "$here/../.." && pwd)"
dist="${SITE_DIST:-$repo/dist}"
registry="registry.service.consul:5000"
image="littb-site-$site"
jobspec="$repo/jobs/littb-site-$site.nomad"

[[ -f "$dist/index.html" ]] || { echo "No build in $dist (index.html missing)" >&2; exit 1; }

# shellcheck source=/dev/null
source "$here/legacy.env"
legacy_var="LEGACY_IMAGE_$(printf '%s' "$site" | tr '[:lower:]' '[:upper:]')"
legacy_image="${!legacy_var:?$legacy_var missing from $here/legacy.env; run build-legacy.sh $site}"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cp "$here/Caddyfile.$site" "$work/Caddyfile"
cp -Rp "$dist" "$work/site"
# Vite does not emit precompressed HTML; a stale one would mask a release.
find "$work/site" -maxdepth 1 \( -name '*.html.gz' -o -name '*.html.br' \) -delete

site_sha256="$(cd "$work/site" && find . -type f -print0 | LC_ALL=C sort -z \
  | xargs -0 shasum -a 256 | shasum -a 256 | cut -d' ' -f1)"
recipe_sha256="$(cat "$here/Dockerfile" "$work/Caddyfile" <(printf '%s' "$legacy_image") \
  | shasum -a 256 | cut -c1-12)"
tag="${site_sha256:0:12}-${recipe_sha256}"

# The cluster is amd64 only. The registry is plain HTTP, hence --tls-verify=false.
printf '==> Building %s/%s:%s\n' "$registry" "$image" "$tag"
podman build --platform linux/amd64 --tls-verify=false \
  --build-arg "LEGACY_IMAGE=$legacy_image" \
  -f "$here/Dockerfile" -t "$registry/$image:$tag" "$work"
podman push --tls-verify=false --digestfile "$work/digest" "$registry/$image:$tag"
digest="$(cat "$work/digest")"
case "$digest" in sha256:*) ;; *) echo "no digest from push" >&2; exit 1 ;; esac
printf '==> Pushed %s/%s@%s\n' "$registry" "$image" "$digest"

git_sha="$(git -C "$repo" rev-parse --short HEAD)"
vars=(-var "image=$registry/$image@$digest" -var "site_sha256=$site_sha256" -var "git_sha=$git_sha")

nomad job validate "${vars[@]}" "$jobspec"

plan_status=0
plan="$(nomad job plan "${vars[@]}" "$jobspec")" || plan_status=$?
printf '%s\n' "$plan"
[[ "$plan_status" -le 1 ]] || exit "$plan_status"

if [[ "$dry_run" -eq 1 ]]; then
  echo "==> Dry run: not registering the job"
  exit 0
fi

index="$(printf '%s\n' "$plan" | awk '/-check-index/{print $5}')"
nomad job run -detach -check-index "$index" "${vars[@]}" "$jobspec"
printf '==> Submitted. Follow with: nomad job status %s\n' "$image"
