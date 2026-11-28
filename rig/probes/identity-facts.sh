#!/usr/bin/env bash
# identity-facts.sh — the measurement leg of probes/identity.sh. Sourced, never run; it needs
# identity-lib.sh first.
#
# It settles two open questions about how Claude Code starts a plugin's MCP server: which
# working directory the server gets, and whether CLAUDE_PROJECT_DIR is in its environment. It
# prints each as a FACT line and asserts nothing about the values; only a missing measurement
# fails, because then the probe measured nothing.
#
# The measurement is a real `claude -p` run from a project dir, with no credential: Claude Code
# starts the plugin's MCP servers before it asks the model anything, and stops at "Not logged
# in". The plugin copy's .mcp.json runs a shim that records `pwd` and the env var, then execs
# what the shipped .mcp.json names.
# shellcheck disable=SC2154  # IDROOT and PLUGIN_DIR come from the files that source this one

# measure_mcp_launch LABEL DIR — start claude in DIR; print FACT lines for what the MCP server saw
measure_mcp_launch() {
    local label="$1" dir="$2" log="$IDROOT/mcp-facts.log" copy="$IDROOT/plugin-copy"
    rm -f "$log"
    (cd "$dir" && env -u CLAUDE_CODE_OAUTH_TOKEN -u ANTHROPIC_API_KEY timeout 90 claude --plugin-dir "$copy" -p "hi" > "$IDROOT/claude-p.out" 2>&1)
    if [ ! -s "$log" ]; then
        fail "claude -p in $label started no MCP server, so its cwd and environment were not measured: $(tail -2 "$IDROOT/claude-p.out" | tr '\n' ' ')"
        return
    fi
    local cwd project_dir
    cwd="$(sed -n 's/^cwd=//p' "$log" | head -1)"
    project_dir="$(sed -n 's/^CLAUDE_PROJECT_DIR=//p' "$log" | head -1)"
    pass "claude -p in $label started the plugin MCP server (measured)"
    info "FACT launched from $label ($dir): the plugin MCP server's cwd is $cwd"
    info "FACT launched from $label ($dir): CLAUDE_PROJECT_DIR in the plugin MCP server's env is $project_dir"
}

leg_facts() {
    local shim="$IDROOT/mcp-shim.sh" copy="$IDROOT/plugin-copy"
    make_plugin_copy "$copy" --keep-mcp
    cat > "$shim" << 'SHIM'
#!/bin/sh
{ echo "cwd=$(pwd)"; echo "CLAUDE_PROJECT_DIR=${CLAUDE_PROJECT_DIR-<unset>}"; } >> "$(dirname "$0")/mcp-facts.log"
exec npx "$@"
SHIM
    chmod +x "$shim"
    python3 - "$copy/.mcp.json" "$shim" << 'PY' || { fail "the plugin copy's .mcp.json could not be rewritten"; return; }
import json, sys
path, shim = sys.argv[1:]
config = json.load(open(path))
server = config["mcpServers"]["rine"]
assert server["command"] == "npx", server
server["command"] = shim
json.dump(config, open(path, "w"))
PY
    measure_mcp_launch "the project root" "$IDROOT/A"
    measure_mcp_launch "a subdirectory of the project" "$IDROOT/A/sub/dir"
    measure_mcp_launch "a dir with no project identity" "$IDROOT/NP"
}
