#!/bin/sh
# Deploy the current dist/ (run the Vite build first) to Red
# (red.litteraturbanken.se): builds the littb-site-red image and runs
# jobs/littb-site-red.nomad. Pass --dry-run to build and push only.
set -e
exec "$(dirname "$0")/deploy/site/release.sh" red "$@"
