#!/bin/sh
# Container entry point (see Dockerfile). Applies pending database migrations, then starts the API.
# Both steps read DATABASE_URL from the environment, or from SSM Parameter Store on Lambda.
set -e
node dist/migrate.js
# exec: node replaces this shell, so it receives the SIGTERM sent on shutdown directly
# and Nest can shut down cleanly (enableShutdownHooks)
exec node dist/main.js
