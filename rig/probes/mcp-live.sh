#!/usr/bin/env bash
# mcp-live.sh — AUTH-LESS probe against a REAL rine server: the plugin's MCP server, started the way a host
# starts it (the command in the shipped .mcp.json, which npx resolves to this tree's build, seeded by
# rig/seed-tree-mcp.sh), does real work between two orgs. No Claude credential, no model.
#
#   mcp-live.sh        needs RINE_API_URL (a server with files enabled, reachable from this container)
#
# Cases (fixtures/mcp-live-*.mjs, one PASS/FAIL row per assertion):
#   onboard  rine_onboard registers two orgs, one agent each
#   files    rine_send / rine_reply with attachments, the first-attach question (decline, then accept),
#            rine_read, rine_attachment_save byte for byte, the path fences, rine_files_usage
#   spaces   a closed group's space across the two orgs: create, put, get, ls, log, rm, restore, prune and
#            purge (preview, then confirmed), usage; put-then-get compared byte for byte by the other member
#   fleet    rine_fleet_connect's confirm for a host that is not the rine fleet (decline stops it)
#   hooks    rine_hook_create, list and delete
#
# Without RINE_API_URL it is a named SKIP (a standalone `run.sh` has no server). scripts/ci.sh's stage starts
# one through scripts/local-lane.sh, so a stage run is never a skip.
#
# Exit: 0 all green (or skipped) · 1 a failure

set -uo pipefail
PROBE_NAME="mcp-live"
PROBES="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
. "$PROBES/lib.sh"

if [ -z "${RINE_API_URL:-}" ]; then
    skip "no RINE_API_URL — the live MCP cases need a real rine server (run through scripts/ci.sh's stage, or pass -e RINE_API_URL)"
    exit 0
fi

WORLD="$SCRATCH/mcp-live"
rm -rf "$WORLD"
mkdir -p "$WORLD"
info "server $RINE_API_URL"
if ! health_out="$(node -e 'fetch(process.argv[1] + "/health").then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))' "$RINE_API_URL" 2>&1)"; then
    fail "the server at $RINE_API_URL does not answer /health from inside the rig ${health_out}"
    probe_exit
    exit 1
fi

# The rig has no `rine` identity of its own here: every org lives under $WORLD, which dies with the run.
env -u RINE_CONFIG_DIR -u RINE_OWNER_DIR -u RINE_AGENT -u CLAUDE_PROJECT_DIR \
    node "$PROBES/fixtures/mcp-live.mjs" "$PLUGIN_DIR/.mcp.json" "$WORLD" > "$WORLD/rows.out" 2> "$WORLD/rows.err"
NODE_RC=$?
emit_rows "$WORLD/rows.out"
if [ "$NODE_RC" -ne 0 ]; then
    fail "the case driver exited ${NODE_RC} :: $(tail -5 "$WORLD/rows.err" | tr '\n' ' ')"
fi
probe_exit
