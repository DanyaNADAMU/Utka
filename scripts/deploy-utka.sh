#!/usr/bin/env bash
# ==============================================================================
# Script: deploy-utka.sh
# Purpose: Atomic deploy for rootless utka Quadlet container(s).
#
#   pull -> one-shot schema push -> preserve rollback image ID -> pin image in
#   Quadlet file(s) -> daemon-reload -> restart ONLY utka component service(s)
#   (never xray.service, subconverter.service, or utka-pod.service)
#   -> self-check -> auto-rollback on failure -> prune.
#
# Runs ON the target host as the service user `apps` (the forced command
# is pinned in the apps user's authorized_keys). Never prompts, never
# interactive: exit codes drive the CI pipeline.
#
# Usage:
#   deploy-utka.sh <image-ref>           # ghcr.io/danyanadamu/utka@sha256:<digest>
#   deploy-utka.sh --rollback            # manual rollback to localhost/utka:rollback
# ==============================================================================
set -euo pipefail

ROLLBACK=0
if [ "${1:-}" = "--rollback" ]; then
    ROLLBACK=1
else
    IMAGE_REF="${1:-}"
fi

UTKA_USER="${UTKA_USER:-apps}"
XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
export XDG_RUNTIME_DIR

QUADLET_DIR="${QUADLET_DIR:-/etc/containers/systemd/users/$(id -u)}"
POD_NAME="${POD_NAME:-utka-pod}"
UTKA_ENV_FILE="${UTKA_ENV_FILE:-$HOME/.config/utka/utka.env}"
STATE_DIR="${STATE_DIR:-$HOME/.local/state/utka}"
STATE_FILE="$STATE_DIR/deploys.json"
SELF_CHECK="${SELF_CHECK:-/usr/local/bin/utka-self-check}"
SELF_CHECK_RETRIES="${SELF_CHECK_RETRIES:-30}"
SELF_CHECK_DELAY="${SELF_CHECK_DELAY:-2}"
ROLLBACK_REF="localhost/utka:rollback"

QUADLET_FILES=()
UNITS=()
CONTAINERS=()

log()  { printf '[deploy-utka] %s\n' "$*"; }
fail() { printf '[deploy-utka] FAIL: %s\n' "$*" >&2; exit 1; }

discover_targets() {
    QUADLET_FILES=()
    UNITS=()
    CONTAINERS=()
    local name
    for name in utka-core utka-sub utka-web; do
        if [ -f "$QUADLET_DIR/${name}.container" ]; then
            QUADLET_FILES+=("$QUADLET_DIR/${name}.container")
            UNITS+=("${name}.service")
            CONTAINERS+=("$name")
        fi
    done

    if [ "${#QUADLET_FILES[@]}" -eq 0 ]; then
        local legacy_quadlet="${QUADLET_FILE:-$QUADLET_DIR/utka.container}"
        if [ -f "$legacy_quadlet" ]; then
            QUADLET_FILES=("$legacy_quadlet")
            UNITS=("${SERVICE:-utka.service}")
            CONTAINERS=("${CONTAINER_NAME:-utka}")
        fi
    fi

    [ "${#QUADLET_FILES[@]}" -gt 0 ] || fail "no utka Quadlet definitions found in $QUADLET_DIR"
}

require_rootless() {
    [ "$(id -un)" = "$UTKA_USER" ] || fail "must run as $UTKA_USER, got $(id -un)"
    local unit
    for unit in "${UNITS[@]}"; do
        systemctl --user is-active "$unit" >/dev/null 2>&1 \
            || fail "service $unit is not active before deploy"
    done
}

current_image_id() {
    local container id=""
    for container in "${CONTAINERS[@]}"; do
        id="$(podman inspect --format '{{.Image}}' "$container" 2>/dev/null || true)"
        if [ -n "$id" ]; then
            printf '%s\n' "$id"
            return 0
        fi
    done
    return 0
}

sync_schema_once() {
    local image_ref="$1"
    if [ "${SKIP_DB_PUSH:-0}" = "1" ] || [ ! -f "$UTKA_ENV_FILE" ]; then
        return 0
    fi
    log "running pre-restart schema sync"
    if podman pod exists "$POD_NAME" >/dev/null 2>&1; then
        podman run --rm --pod="$POD_NAME" --group-add=keep-groups \
            -v /var/run/postgresql:/var/run/postgresql:z \
            --env-file "$UTKA_ENV_FILE" \
            -e UTKA_DB_PUSH_ONLY=true \
            "$image_ref" || fail "schema sync failed for $image_ref"
    else
        podman run --rm --userns=keep-id --group-add=keep-groups --net=host \
            -v /var/run/postgresql:/var/run/postgresql:z \
            --env-file "$UTKA_ENV_FILE" \
            -e UTKA_DB_PUSH_ONLY=true \
            "$image_ref" || fail "schema sync failed for $image_ref"
    fi
}

record_state() {
    mkdir -p "$STATE_DIR"
    python3 - "$STATE_FILE" "$1" "$2" "$3" <<'PYEOF'
import json, sys, time, os
path, ref, prev, new = sys.argv[1:5]
state = {"deploys": []}
if os.path.exists(path):
    try:
        with open(path) as f:
            state = json.load(f)
    except Exception:
        state = {"deploys": []}
state.setdefault("deploys", []).append({
    "ts": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
    "image": ref, "previous": prev, "deployed": new,
    "rolled_back": False,
})
with open(path, "w") as f:
    json.dump(state, f, indent=2)
PYEOF
}

mark_rollback() {
    python3 - "$STATE_FILE" <<'PYEOF'
import json, sys
path = sys.argv[1]
try:
    with open(path) as f:
        state = json.load(f)
    if state.get("deploys"):
        state["deploys"][-1]["rolled_back"] = True
        with open(path, "w") as f:
            json.dump(state, f, indent=2)
except Exception:
    pass
PYEOF
}

pin_quadlet_file() {
    local file="$1" ref="$2" tmp
    tmp="$(mktemp)"
    awk -v image="$ref" '
        BEGIN { done = 0 }
        !done && /^Image=/ { print "Image=" image; done = 1; next }
        { print }
        END { if (!done) print "Image=" image }
    ' "$file" > "$tmp"
    cat "$tmp" > "$file"
    rm -f "$tmp"
}

pin_quadlets() {
    local ref="$1" file
    for file in "${QUADLET_FILES[@]}"; do
        pin_quadlet_file "$file" "$ref"
    done
}

restart_services() {
    local unit
    for unit in "${UNITS[@]}"; do
        systemctl --user reset-failed "$unit" 2>/dev/null || true
    done
    systemctl --user daemon-reload
    for unit in "${UNITS[@]}"; do
        systemctl --user restart "$unit"
    done
}

self_check() {
    [ -x "$SELF_CHECK" ] || { log "self-check probe missing: $SELF_CHECK"; return 1; }
    local attempt
    for attempt in $(seq 1 "$SELF_CHECK_RETRIES"); do
        if "$SELF_CHECK"; then
            [ "$attempt" -gt 1 ] && log "self-check passed on attempt $attempt"
            return 0
        fi
        sleep "$SELF_CHECK_DELAY"
    done
    return 1
}

prune_images() {
    podman image prune -f >/dev/null 2>&1 || true
}

do_rollback() {
    local image_id="$1"
    log "rolling back to utka:rollback ($image_id)"
    podman tag "$image_id" "$ROLLBACK_REF" 2>/dev/null || true
    pin_quadlets "$ROLLBACK_REF"
    restart_services
    if self_check; then
        log "rollback OK, service(s) healthy on previous image"
    else
        fail "rollback also failed self-check; MANUAL INTERVENTION REQUIRED"
    fi
    mark_rollback || true
}

main() {
    discover_targets
    require_rootless

    if [ "$ROLLBACK" = 1 ]; then
        local image_id
        image_id="$(podman image inspect --format '{{.Id}}' "$ROLLBACK_REF" 2>/dev/null)" \
            || fail "no utka:rollback image recorded"
        do_rollback "$image_id"
        prune_images
        exit 0
    fi

    [ -n "$IMAGE_REF" ] || fail "usage: $0 <image-ref> | --rollback"

    log "pulling $IMAGE_REF"
    podman pull "$IMAGE_REF" >/dev/null || fail "pull failed: $IMAGE_REF"

    sync_schema_once "$IMAGE_REF"

    local new_id prev_id
    new_id="$(podman image inspect --format '{{.Id}}' "$IMAGE_REF")" \
        || fail "cannot resolve image ID for $IMAGE_REF"
    prev_id="$(current_image_id)"

    log "previous image ID: ${prev_id:-<none>}"
    if [ -n "$prev_id" ] && [ "$prev_id" != "$new_id" ]; then
        podman tag "$prev_id" "$ROLLBACK_REF" || true
    fi

    pin_quadlets "$IMAGE_REF"
    restart_services

    if self_check; then
        log "self-check OK: deployed $IMAGE_REF ($new_id) to ${UNITS[*]}"
        record_state "$IMAGE_REF" "$prev_id" "$new_id"
        prune_images
        log "deploy complete"
        exit 0
    fi

    log "self-check FAILED after deploying $IMAGE_REF"
    if [ -n "$prev_id" ] && [ "$prev_id" != "$new_id" ]; then
        record_state "$IMAGE_REF" "$prev_id" "$new_id" || true
        do_rollback "$prev_id"
        fail "deploy failed and was rolled back; CI must fail"
    fi
    fail "self-check failed with no previous image ID to roll back to"
}

main "$@"
