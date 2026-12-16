#!/bin/sh
# Container entry point (see Dockerfile). Applies pending database migrations, then starts the API.
# Two instances starting at once is safe: `prisma migrate deploy` takes a database lock.
set -e
npx --no-install prisma migrate deploy
# exec: node replaces this shell and becomes PID 1, so it receives Cloud Run's SIGTERM directly
# and Nest can shut down cleanly (enableShutdownHooks)
exec node dist/main.js
