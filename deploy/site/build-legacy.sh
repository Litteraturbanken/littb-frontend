#!/usr/bin/env bash
# Snapshot the files that the webservers' site directories carry outside the
# Vite build into a files-only image, and pin it in deploy/site/legacy.env.
# Run once per site; deploy/site/release.sh copies the image into every
# release.
#
# Ran on 2026-12-09. The site directories were deleted from the webservers
# afterwards, so the images pinned in legacy.env are now the only copy of
# these files; to change them, build from those images instead.
#
#   deploy/site/build-legacy.sh live   # ~/sites/lb.se on lb-webserver-a
#   deploy/site/build-legacy.sh red    # ~/sites/red.lb.se
#
# Left out: what dist/ provides (assets/, img/, index.html), files the
# webservers never serve from the site directory (sitemaps, urn.xml: NFS;
# release/: the littb-release proxy), the bundle report and stray files.
set -euo pipefail

site="${1:-}"
case "$site" in
  live) remote_dir="sites/lb.se" ;;
  red) remote_dir="sites/red.lb.se" ;;
  *) echo "Usage: $0 live|red" >&2; exit 2 ;;
esac

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
registry="registry.service.consul:5000"
image="littb-site-legacy-$site"
host="${LEGACY_HOST:-lb-webserver-a}"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/site"

rsync -a \
  --exclude '/assets/' --exclude '/img/' --exclude '/index.html' \
  --exclude '/sitemap*' --exclude '/urn.xml' --exclude '/release/' \
  --exclude '/report.html' --exclude '/TEST' --exclude '/.htaccess' \
  --exclude '/robots.txt.bak-*' \
  "$host:$remote_dir/" "$work/site/"

printf '==> Files kept from %s:%s\n' "$host" "$remote_dir"
(cd "$work/site" && find . -maxdepth 1 -mindepth 1 | sort)

cat > "$work/Dockerfile" <<'EOF'
FROM scratch
COPY site/ /site/
EOF

tag="$(cd "$work/site" && find . -type f -print0 | LC_ALL=C sort -z \
  | xargs -0 shasum -a 256 | shasum -a 256 | cut -c1-12)"
digestfile="$work/digest"

podman build --platform linux/amd64 -t "$registry/$image:$tag" "$work"
podman push --tls-verify=false --digestfile "$digestfile" "$registry/$image:$tag"
digest="$(cat "$digestfile")"
case "$digest" in sha256:*) ;; *) echo "no digest from push" >&2; exit 1 ;; esac

var="LEGACY_IMAGE_$(printf '%s' "$site" | tr '[:lower:]' '[:upper:]')"
envfile="$here/legacy.env"
touch "$envfile"
grep -v "^$var=" "$envfile" > "$work/legacy.env" || true
printf '%s=%s/%s@%s\n' "$var" "$registry" "$image" "$digest" >> "$work/legacy.env"
sort "$work/legacy.env" > "$envfile"
printf '==> Pinned %s in %s\n' "$var" "$envfile"
