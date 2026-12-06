#!/bin/sh
# Audit every project against the current agent-rules version.
#
# Why: "we will upgrade the other repositories when we get to them" is only
# safe if getting to them is detected mechanically. The marker lives in each
# repository's AGENTS.md front-matter; this script turns the marker into a
# list, and the list into an exit code.
#
# Front-matter is deliberately restricted to single-line `key: value` pairs
# between `---` fences so POSIX awk can parse it without a YAML library.
#
# Usage:
#   repo-audit.sh [--root DIR] [--current N] [--stale] [--check] [--json]
#
# Exit: 0 ok, 1 stale repositories under --check, 2 usage error.
set -eu

ROOT="/Projects"
CURRENT=2
STALE_ONLY=0
CHECK=0
JSON=0

while [ $# -gt 0 ]; do
    case "$1" in
        --root) ROOT="$2"; shift 2 ;;
        --current) CURRENT="$2"; shift 2 ;;
        --stale) STALE_ONLY=1; shift ;;
        --check) CHECK=1; shift ;;
        --json) JSON=1; shift ;;
        -h|--help) sed -n '2,18p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
        *) echo "repo-audit: unknown argument: $1" >&2; exit 2 ;;
    esac
done

[ -d "$ROOT" ] || { echo "repo-audit: no such directory: $ROOT" >&2; exit 2; }
ROOT=$(cd "$ROOT" && pwd)

TAB=$(printf '\t')
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
ROWS="$TMP/rows"
: > "$ROWS"

# read_fm <file> <key> -> value or empty. Strict: stops at the second `---`,
# ignores indented or multiline values, so a malformed file is visible instead
# of silently mis-parsed.
read_fm() {
    file=$1
    key=$2
    awk -v key="$key" '
        NR == 1 && $0 != "---" { exit }
        NR == 1 { inside = 1; next }
        inside && $0 == "---" { exit }
        inside && index($0, key ":") == 1 {
            value = substr($0, length(key) + 2)
            sub(/^[ \t]+/, "", value)
            sub(/[ \t]+$/, "", value)
            print value
            exit
        }
    ' "$file"
}

has_multiline_fm() {
    # A continuation line (indented, no `key:` prefix) inside the fence means
    # the file uses YAML we cannot parse. Report it rather than guess.
    # Exit 0 = multiline detected, 1 = single-line front-matter.
    awk '
        NR == 1 { if ($0 != "---") { done = 1 } else { inside = 1 }; next }
        inside && !done && $0 == "---" { done = 1; next }
        inside && !done && /^[ \t]+[^ \t]/ { bad = 1 }
        END { exit (bad ? 0 : 1) }
    ' "$1"
}

# shellcheck disable=SC2016
for dir in "$ROOT"/*/; do
    name=$(basename "$dir")
    case "$name" in
        .*) continue ;;
    esac
    [ -e "${dir}.git" ] || continue

    rules="$dir/AGENTS.md"
    if [ ! -f "$rules" ]; then
        printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' \
            "$name" "-" "-" "0" "0" "no" "no" "unversioned" "no rules file" >> "$ROWS"
        continue
    fi

    ruleset=$(read_fm "$rules" ruleset)
    class=$(read_fm "$rules" class)
    staging=$(read_fm "$rules" staging)
    production=$(read_fm "$rules" production)
    lines=$(wc -l < "$rules" | tr -d ' ')
    adrs=$(find "$dir/docs/adr" -maxdepth 1 -type f -name '[0-9]*.md' 2>/dev/null | wc -l | tr -d ' ')
    index=no
    [ -f "$dir/docs/adr/INDEX.md" ] && index=yes
    hooks=no
    [ -x "$dir/.githooks/pre-commit" ] && hooks=yes

    malformed=no
    if has_multiline_fm "$rules"; then
        malformed=yes
    fi

    state=ok
    note=""
    if [ "$ruleset" = frozen ]; then
        # Frozen means deliberately out of scope: shape inside is not policed.
        state=frozen
    elif [ "$malformed" = yes ]; then
        state=malformed
        note="multiline front-matter"
    elif [ -z "$ruleset" ]; then
        state=unversioned
        note="no ruleset marker"
    elif [ "$ruleset" -lt "$CURRENT" ] 2>/dev/null; then
        state=stale
        note="ruleset $ruleset < $CURRENT"
    fi

    printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' \
        "$name" "${ruleset:--}" "${class:--}:${staging:--}/${production:--}" \
        "$lines" "$adrs" "$index" "$hooks" "$state" "$note" >> "$ROWS"
done

# --- output -----------------------------------------------------------------

if [ "$JSON" -eq 1 ]; then
    printf '{\n  "current": %s,\n  "repos": [\n' "$CURRENT"
    first=1
    while IFS="$TAB" read -r name ruleset env lines adrs index hooks state note; do
        [ "$first" -eq 1 ] || printf ',\n'
        first=0
        printf '    {"repo":"%s","ruleset":"%s","env":"%s","lines":%s,"adrs":%s,"index":"%s","hooks":"%s","state":"%s"}' \
            "$name" "$ruleset" "$env" "$lines" "$adrs" "$index" "$hooks" "$state"
    done < "$ROWS"
    printf '\n  ]\n}\n'
else
    printf '%-12s %-7s %-22s %6s %5s %5s %5s  %s\n' \
        REPO RULESET ENV LINES ADRS INDEX HOOKS STATE
    while IFS="$TAB" read -r name ruleset env lines adrs index hooks state note; do
        if [ "$STALE_ONLY" -eq 1 ]; then
            case "$state" in
                stale|unversioned|malformed) ;;
                *) continue ;;
            esac
        fi
        suffix=""
        [ -n "$note" ] && suffix=" ($note)"
        printf '%-12s %-7s %-22s %6s %5s %5s %5s  %s%s\n' \
            "$name" "$ruleset" "$env" "$lines" "$adrs" "$index" "$hooks" "$state" "$suffix"
    done < "$ROWS"
fi

STALE_COUNT=$(awk -F'\t' '$8 == "stale" || $8 == "unversioned" || $8 == "malformed"' "$ROWS" | wc -l | tr -d ' ')

if [ "$CHECK" -eq 1 ] && [ "$STALE_COUNT" -gt 0 ]; then
    [ "$JSON" -eq 1 ] || printf '\nrepo-audit: %s repositories below ruleset %s and not frozen\n' \
        "$STALE_COUNT" "$CURRENT" >&2
    exit 1
fi

exit 0