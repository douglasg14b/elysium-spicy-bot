#!/usr/bin/env sh
set -e
# --silent: pnpm's "> name@version script" banners are plain text, and every line this
# container prints must be one JSON object (src/features-system/logging/).
pnpm --silent migrate:latest
exec pnpm --silent start
