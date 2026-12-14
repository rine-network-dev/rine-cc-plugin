#!/usr/bin/env bash
# identity-legs.sh — the auth-less legs of probes/identity.sh. Sourced, never run; it needs
# identity-lib.sh first. Each leg reads values from `rine --json whoami`, from the stub
# server's log of who signed each request, or from the MCP server's ListTools.
# shellcheck disable=SC2154  # IDROOT, ID_*, HANDLE_*, PROBES come from the files that source this one

# check_case LABEL PROJECT_DIR WANT_CONFIG_DIR WANT_SOURCE WANT_AGENT_ID WANT_HANDLE WANT_SHOWN — whoami run
# from a cwd that is no project, with CLAUDE_PROJECT_DIR naming the project, as a hook runs it.
# config_dir is where the files are read (the store entry); config_dir_shown is the .rine as found.
check_case() {
    local label="$1" project="$2" out
    : > "$STUB_LOG"
    out="$(whoami_json "$IDROOT/where" "$project")"
    expect "$label config_dir" "$(json_get "$out" config_dir)" "$3"
    expect "$label config_dir_shown" "$(json_get "$out" config_dir_shown)" "$7"
    expect "$label source" "$(json_get "$out" source)" "$4"
    expect "$label principal" "$(json_get "$out" principal)" "agent:$5"
    expect "$label agent" "$(json_get "$out" agent)" "$6"
    expect "$label signed on the wire as" "$(wire_principal 'GET /whoami')" "agent:$5"
}

leg_resolution() {
    local global="$HOME/.config/rine" store="$HOME/.config/rine-ids"
    check_case "A (rine identity new alpha --here)" "$IDROOT/A" "$store/project.alpha" project "$ID_ALPHA" "$HANDLE_ALPHA" "$IDROOT/A/.rine"
    check_case "B (identity new, then bind)" "$IDROOT/B" "$store/bravo" project "$ID_BRAVO" "bravo@$ORG_SLUG.rine.network" "$IDROOT/B/.rine"
    check_case "W (worktree of A, bound to wtree)" "$IDROOT/W" "$store/wtree" project "$ID_WTREE" "wtree@$ORG_SLUG.rine.network" "$IDROOT/W/.rine"
    check_case "a dir with no project identity" "$IDROOT/NP" "$global" global "$ID_GLOBAL" "$HANDLE_GLOBAL" "$global"
    expect "A/.rine is a link to the store entry" "$(readlink "$IDROOT/A/.rine")" "$HOME/.config/rine-ids/project.alpha"
    expect "W/.rine is a link to the store entry" "$(readlink "$IDROOT/W/.rine")" "$HOME/.config/rine-ids/wtree"
    local out
    out="$(whoami_json "$IDROOT/A/sub/dir")"
    expect "whoami from A/sub/dir (no CLAUDE_PROJECT_DIR) config_dir" "$(json_get "$out" config_dir)" "$store/project.alpha"
    expect "whoami from A/sub/dir (no CLAUDE_PROJECT_DIR) config_dir_shown" "$(json_get "$out" config_dir_shown)" "$IDROOT/A/.rine"
    expect "whoami from A/sub/dir source" "$(json_get "$out" source)" project
}

leg_copies() {
    local out
    mkdir -p "$IDROOT/C" "$IDROOT/D"
    cp -r "$IDROOT/A/.rine" "$IDROOT/C/.rine"
    expect "C/.rine in the registry before adopt" "$(bound_entry "$IDROOT/C/.rine")" "<missing>"
    out="$(whoami_json "$IDROOT/C")"
    expect "link copy C: source" "$(json_get "$out" source)" global
    expect "link copy C: config_dir" "$(json_get "$out" config_dir)" "$HOME/.config/rine"
    expect "link copy C: refused dir" "$(json_get "$out" refused_project_dirs.0.dir)" "$IDROOT/C/.rine"
    expect "link copy C: also_bound_at" "$(json_get "$out" refused_project_dirs.0.also_bound_at)" "$IDROOT/A/.rine"
    cp -rL "$IDROOT/A/.rine" "$IDROOT/D/.rine"
    out="$(whoami_json "$IDROOT/D")"
    expect "folder copy D: source" "$(json_get "$out" source)" global
    expect "folder copy D: refused dir" "$(json_get "$out" refused_project_dirs.0.dir)" "$IDROOT/D/.rine"
    expect "folder copy D: copied_from" "$(json_get "$out" refused_project_dirs.0.copied_from)" "$HOME/.config/rine-ids/project.alpha"
    out="$(cd "$IDROOT/C" && rine --json identity adopt --confirm "$HANDLE_ALPHA" 2> /dev/null)"
    expect "adopt in C: ok" "$(json_get "$out" ok)" True
    expect "adopt in C: handle" "$(json_get "$out" handle)" "$HANDLE_ALPHA"
    out="$(whoami_json "$IDROOT/C")"
    expect "C after adopt: config_dir" "$(json_get "$out" config_dir)" "$HOME/.config/rine-ids/project.alpha"
    expect "C after adopt: config_dir_shown" "$(json_get "$out" config_dir_shown)" "$IDROOT/C/.rine"
    expect "C after adopt: source" "$(json_get "$out" source)" project
    expect "C after adopt: principal" "$(json_get "$out" principal)" "agent:$ID_ALPHA"
    expect "C after adopt: registry store entry" "$(bound_entry "$IDROOT/C/.rine")" project.alpha
}

leg_unpinned() {
    local out second
    (cd "$IDROOT/NP" && rine --json agent create --name second > "$IDROOT/second.json" 2> /dev/null)
    second="$(json_get "$(cat "$IDROOT/second.json")" id)"
    : > "$STUB_LOG"
    out="$(whoami_json "$IDROOT/NP")"
    expect "unpinned two-agent dir: agent" "$(json_get "$out" agent)" "$HANDLE_GLOBAL"
    expect "unpinned two-agent dir: signs as" "$(wire_principal 'GET /whoami')" "agent:$ID_GLOBAL"
    : > "$STUB_LOG"
    out="$(cd "$IDROOT/NP" && RINE_AGENT=second rine --json whoami 2> /dev/null)"
    expect "RINE_AGENT=second: agent" "$(json_get "$out" agent)" "second@$ORG_SLUG.rine.network"
    expect "RINE_AGENT=second: signs as" "$(wire_principal "GET /agents/$second/keys")" "$(json_get "$out" tiers.admin)"
}

leg_limits() {
    local refused control
    refused="$(cd "$IDROOT/NP" && RINE_AGENT_ONLY=1 rine org branch create x --to abc 2>&1)"
    control="$(cd "$IDROOT/NP" && rine org branch create x --to abc 2>&1)"
    expect_has "RINE_AGENT_ONLY=1 rine org branch create" "$refused" "keeps this runtime to its own agent"
    expect_has "the same command without it (control)" "$control" "recipient key must be 1216 bytes"
    mcp_tools default "" "$IDROOT/A"
    mcp_tools admin0 "RINE_MCP_ADMIN=0" "$IDROOT/A"
    mcp_tools confirm "RINE_MCP_CONFIRM=all" "$IDROOT/A"
    expect_has "default ListTools names an admin tool" "$(json_get "${MCP[default]}" names)" rine_onboard
    if [[ "$(json_get "${MCP[admin0]}" names)" == *rine_onboard* ]]; then
        fail "RINE_MCP_ADMIN=0 still lists rine_onboard"
    else
        pass "RINE_MCP_ADMIN=0 lists no rine_onboard ($(json_get "${MCP[admin0]}" count) of $(json_get "${MCP[default]}" count) tools)"
    fi
    expect "default ListTools: tools with annotations" "$(json_get "${MCP[default]}" annotated)" "$(json_get "${MCP[default]}" count)"
    expect "default ListTools: tools with a requiresUserInteraction marker (only the fleet sign-in link)" "$(json_get "${MCP[default]}" marked)" rine_fleet_connect
    expect "RINE_MCP_CONFIRM=all (control): tools with the marker" "$(json_get "${MCP[confirm]}" marked | tr ',' '\n' | grep -c .)" "$(json_get "${MCP[confirm]}" count)"
    expect "rine_whoami over MCP started in A: config_dir" "$(json_get "${MCP[default]}" whoami.config_dir)" "$HOME/.config/rine-ids/project.alpha"
    expect "rine_whoami over MCP started in A: config_dir_shown" "$(json_get "${MCP[default]}" whoami.config_dir_shown)" "$IDROOT/A/.rine"
    mcp_tools sub "" "$IDROOT/A/sub/dir"
    expect "rine_whoami over MCP started in A/sub/dir: config_dir" "$(json_get "${MCP[sub]}" whoami.config_dir)" "$HOME/.config/rine-ids/project.alpha"
    expect "rine_whoami over MCP started in A/sub/dir: config_dir_shown" "$(json_get "${MCP[sub]}" whoami.config_dir_shown)" "$IDROOT/A/.rine"
}

# mcp_tools KEY "ENV=value" PROJECT — start the plugin's MCP server in PROJECT (the way a host does:
# cwd and CLAUDE_PROJECT_DIR both the project) and keep its summary JSON in MCP[KEY]
declare -A MCP
mcp_tools() {
    local key="$1" setting="$2" project="$3"
    MCP[$key]="$(cd "$SCRATCH" && env ${setting:+"$setting"} CLAUDE_PROJECT_DIR="$project" node "$PROBES/fixtures/mcp-session.mjs" "$PLUGIN_DIR/.mcp.json" "$project" --call rine_whoami 2> /dev/null)"
    if [ -z "${MCP[$key]}" ]; then
        fail "the MCP server ($key) listed nothing"
        MCP[$key]='{"count":0,"names":[],"annotated":0,"marked":"","whoami":{}}'
    fi
}
