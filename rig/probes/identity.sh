#!/usr/bin/env bash
# identity.sh — which identity a Claude Code session acts as: the project's, a worktree's, the
# global one, or none because the project's folder is a copy. Runs INSIDE the rig only.
#
#   identity.sh [--authless | --model | --all]     (default --all)
#
# AUTH-LESS leg (always runs). One org on a stub server (fixtures/stub-api.mjs), a private HOME,
# and the built CLI and MCP server seeded by rig/seed-tree-mcp.sh. It checks, from values read
# out of `rine --json whoami`, the stub's log of who signed each request, and the MCP server's
# ListTools:
#   1. whoami from a cwd that is no project, with CLAUDE_PROJECT_DIR set, for a `new --here`
#      project, a `new` + `bind` project, a git worktree and a dir with no identity;
#   2. a `cd` into a project subdirectory;
#   3. a copied `.rine` link and a copied folder: refused with the reason, then adopted;
#   4. a two-agent global dir: unpinned it signs as its default agent, with RINE_AGENT it signs as
#      the org and acts as the named one;
#   5. RINE_AGENT_ONLY=1 refusing an org command, RINE_MCP_ADMIN=0 listing no admin tool, and
#      the default ListTools carrying annotations and the requiresUserInteraction marker on
#      rine_fleet_connect alone (its sign-in link is a credential).
# Then it prints two FACTs about how Claude Code starts the plugin's MCP server (asserting nothing
# about the values): its cwd, and whether CLAUDE_PROJECT_DIR is in its environment.
#
# MODEL leg (needs a credential; otherwise a named SKIP, exit 2 under CC_RIG_REQUIRE_MODEL=1): a
# real `claude` in tmux shows the identity in the status line, the plugin's rine_whoami reports
# the project's dir, the guard denies reading .rine/profiles.json, and /rine-identity creates a
# project identity after one confirmation.
#
# Exit: 0 all green · 1 a failure · 2 the model leg demanded without a credential

set -uo pipefail
PROBE_NAME="identity"
PROBES="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
. "$PROBES/lib.sh"
# shellcheck source=identity-lib.sh
. "$PROBES/identity-lib.sh"
# shellcheck source=identity-legs.sh
. "$PROBES/identity-legs.sh"
# shellcheck source=identity-facts.sh
. "$PROBES/identity-facts.sh"

MODE="${1:---all}"
case "$MODE" in
    --authless | --model | --all) ;;
    *) printf 'usage: identity.sh [--authless | --model | --all]\n'; exit 2 ;;
esac

# leg_verdict NAME FAIL_BEFORE — one PASSED/FAILED line for a leg that ran since FAIL_BEFORE failures
leg_verdict() {
    if [ "$FAIL_COUNT" -gt "$2" ]; then
        printf 'FAILED %s (%d assertions failed)\n' "$1" "$((FAIL_COUNT - $2))"
    else
        printf 'PASSED %s\n' "$1"
    fi
}

# A model leg that cannot run says so by name, and fails closed when it was demanded.
if [ "$MODE" != "--authless" ] && ! have_cc_credential && [ "${CC_RIG_REQUIRE_MODEL:-0}" = "1" ]; then
    printf 'FAIL  model leg required (CC_RIG_REQUIRE_MODEL=1) but %s\n' "$NO_CREDENTIAL_LINE"
    exit 2
fi

setup_world || { probe_exit; exit 1; }
printf 'world        %s (org %s, global agent %s)\n' "$IDROOT" "$ORG_SLUG" "$GLOBAL_AGENT"

if [ "$MODE" != "--model" ]; then
    before="$FAIL_COUNT"
    leg_resolution
    leg_copies
    leg_unpinned
    leg_limits
    leg_facts
    leg_verdict "auth-less leg" "$before"
fi

if [ "$MODE" != "--authless" ]; then
    if have_cc_credential; then
        # shellcheck source=identity-model.sh
        . "$PROBES/identity-model.sh"
        before="$FAIL_COUNT"
        leg_model
        leg_verdict "model leg" "$before"
    else
        skip "$NO_CREDENTIAL_LINE"
        printf 'SKIPPED model leg (no credential)\n'
    fi
fi

probe_exit
