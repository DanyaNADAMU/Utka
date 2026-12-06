#!/bin/sh
# ==============================================================================
# Utka Unified Container Entrypoint
# Dynamically runs utka-core, utka-sub, and/or utka-web based on flags while
# forwarding SIGTERM/SIGINT cleanly so utka-core flushes traffic before exit.
# ==============================================================================
set -e

# Ignore SIGHUP so terminal disconnects or conmon socket events do not terminate PID 1
trap '' HUP

echo "[Utka] Preparing additive schema changes..."
# `prisma db push` refuses to add a UNIQUE constraint to a populated table,
# because it cannot prove existing rows are unique, and its advice is
# --accept-data-loss — a flag that would also rubber-stamp a genuinely
# destructive change on some later deploy. The column below is new, so every
# existing value is NULL and NULLs never collide. Create exactly the index
# Prisma would create, under the name it expects, so the push finds the
# finished state instead of asking for a blanket waiver.
prisma db execute --schema prisma/schema.prisma --stdin <<'SQL' || true
DO $$
BEGIN
  IF to_regclass('"Subscription"') IS NOT NULL THEN
    ALTER TABLE "Subscription" ADD COLUMN IF NOT EXISTS "tokenKey" TEXT;
    CREATE UNIQUE INDEX IF NOT EXISTS "Subscription_tokenKey_key"
      ON "Subscription" ("tokenKey");
  END IF;
END $$;
SQL

echo "[Utka] Syncing PostgreSQL database schema..."
prisma db push --skip-generate

ENABLE_CORE="${UTKA_ENABLE_CORE:-${ENABLE_WORKER:-true}}"
ENABLE_SUB="${UTKA_ENABLE_SUB:-${ENABLE_SUB:-true}}"
ENABLE_WEB="${UTKA_ENABLE_WEB:-${ENABLE_UI:-false}}"

if [ "$ENABLE_CORE" != "true" ] && [ "$ENABLE_SUB" != "true" ] && [ "$ENABLE_WEB" != "true" ]; then
    echo "[Utka] Error: No components enabled. At least one of CORE, SUB, or WEB must be enabled."
    exit 1
fi

CHILD_PIDS=""

# shellcheck disable=SC2317
shutdown() {
    for pid in $CHILD_PIDS; do
        kill -TERM "$pid" 2>/dev/null || true
    done
    wait 2>/dev/null || true
    exit 0
}

trap shutdown TERM INT

# 1. Start utka-core in the background if enabled
if [ "$ENABLE_CORE" = "true" ]; then
    echo "[Utka] Starting utka-core (background stats & sync engine)..."
    if [ -f /app/core.js ]; then
        node /app/core.js &
    else
        node /app/worker.js &
    fi
    CHILD_PIDS="$CHILD_PIDS $!"
fi

# 2. Start utka-sub in the background if enabled alongside web, or foreground otherwise
if [ "$ENABLE_WEB" = "true" ]; then
    if [ "$ENABLE_SUB" = "true" ]; then
        echo "[Utka] Starting utka-sub (subscription delivery engine on port 8008)..."
        node /app/sub.js &
        CHILD_PIDS="$CHILD_PIDS $!"
    fi
    echo "[Utka] Starting utka-web (administrative UI on port 3000)..."
    node /app/server.js &
    CHILD_PIDS="$CHILD_PIDS $!"
elif [ "$ENABLE_SUB" = "true" ]; then
    echo "[Utka] Starting utka-sub (subscription delivery engine on port 8008)..."
    node /app/sub.js &
    CHILD_PIDS="$CHILD_PIDS $!"
fi

# Wait for any foreground/background child to exit and propagate its exit status
set +e
wait
EXIT_CODE=$?
set -e
exit "$EXIT_CODE"
