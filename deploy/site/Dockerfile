# The Vite build (dist/) of litteraturbanken.se or Red in a Caddy image.
# Built and deployed by deploy/site/release.sh <live|red>; runs as
# jobs/littb-site-<live|red>.nomad.
#
# The build context is assembled by release.sh:
#   Caddyfile  deploy/site/Caddyfile.<site>
#   site/      dist/
# LEGACY_IMAGE holds the files the webservers' site directories carried
# outside the Vite build (favicon.ico, fonts/, robots.txt). It is a files-only
# image pinned by digest in deploy/site/legacy.env; deploy/site/build-legacy.sh
# made it from the trees on lb-webserver-a.
ARG LEGACY_IMAGE
FROM ${LEGACY_IMAGE} AS legacy

FROM docker.io/library/caddy:2.10.2-alpine

COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=legacy /site/ /srv/site/
# dist/ replaces assets/, img/ and index.html, as rsync --delete did.
COPY site/ /srv/site/

# Caddy listens on $PORT (the job sets it from the Nomad port).
ENV PORT=8080
