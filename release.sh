#!/bin/sh
# Deploy the current dist/ (run the Vite build first) to litteraturbanken.se:
# builds the littb-site-live image and runs jobs/littb-site-live.nomad.
# Pass --dry-run to build and push without registering the job.
set -e
exec "$(dirname "$0")/deploy/site/release.sh" live "$@"
