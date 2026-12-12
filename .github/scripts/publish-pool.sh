#!/usr/bin/env bash
# Copies planned artifacts into the pool, regenerates the index, and pushes the changes.
#
# One commit keeps the index a pure function of the pool, so a failed run publishes nothing.

set -euo pipefail
# shellcheck source=.github/scripts/lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

base="$(pages_base_url)"
echo "Serving the pool from ${base}/pool"

count="$(jq 'length' "$PLAN")"
jq -r '.[] | [.zip, .file] | @tsv' "$PLAN" > plan.tsv

# Missing artifact.
while IFS=$'\t' read -r zip _; do
    [ -f "$zip" ] || { echo "::error::missing artifact ${zip}"; exit 1; }
done < plan.tsv

attempt_publish() {
    mkdir -p "$POOL_CHECKOUT/pool"

    while IFS=$'\t' read -r zip file; do
        # Retries reset the checkout, so we need to copy the artifact here.
        cp "$zip" "$POOL_CHECKOUT/pool/${file}" || return 1
    done < plan.tsv

    bun run generate-index \
        --dist "$POOL_CHECKOUT/pool" \
        --base-url "${base}/pool" \
        --out "$POOL_CHECKOUT/index.json" || return 1

    git -C "$POOL_CHECKOUT" add pool index.json || return 1
    if [ "${GITHUB_REPOSITORY,,}" = 'z3em99/valenced-plugins' ] && [ -f "$POOL_CHECKOUT/plugin-dates.json" ]; then
        local stamp
        stamp="$(date -u +%Y-%m-%dT%H:%M:%SZ)" || return 1
        python3 plugins/plugin-information/scripts/record-pool-dates.py "$POOL_CHECKOUT" "$stamp" || return 1
        python3 plugins/plugin-information/scripts/build-notes.py "$PWD" "$POOL_CHECKOUT/plugin-notes.json" || return 1
        git -C "$POOL_CHECKOUT" add plugin-dates.json plugin-notes.json || return 1
        GIT_AUTHOR_DATE="$stamp" GIT_COMMITTER_DATE="$stamp" commit_pool "Pool already holds this plan." "Publish ${count} plugin release(s)"
    else
        commit_pool "Pool already holds this plan." "Publish ${count} plugin release(s)"
    fi
}

for attempt in 1 2 3; do
    if attempt_publish; then
        exit 0
    fi

    echo "Publish attempt ${attempt} failed. Syncing with ${POOL_BRANCH}."
    git -C "$POOL_CHECKOUT" fetch origin "$POOL_BRANCH" || break
    git -C "$POOL_CHECKOUT" reset --hard "origin/${POOL_BRANCH}" || break
done

echo "::error::could not publish the pool after 3 attempts"
exit 1
