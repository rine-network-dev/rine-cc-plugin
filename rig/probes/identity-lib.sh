#!/usr/bin/env bash
# identity-lib.sh — the world and the helpers behind probes/identity.sh. Sourced, never run.
#
# The world is one org served by fixtures/stub-api.mjs (a stand-in server: the probe measures
# which directory the client resolves and which principal it signs as, not what a server would
# admit), a private HOME, and these folders under $IDROOT:
#   where/    a cwd that is no project           NP/   a project dir with no identity
#   A/        a git repo bound to project.alpha  B/    bound to bravo (identity new, then bind)
#   W/        a git worktree of A, bound to wtree  fresh/ unbound; its name is a valid identity name
# The global agent `glob` lives in $HOME/.config/rine; `rine identity new` needs a name of 2+
# characters, so the agents are glob, alpha, bravo, wtree and second.
# shellcheck disable=SC2154  # PROBES is assigned by the driver that sources this file

IDROOT="$SCRATCH/identity"
STUB_LOG="$IDROOT/stub.log"
STUB_PID=""
readonly GLOBAL_AGENT=glob
readonly ORG_SLUG=orgx

# --- assertions: every one compares a value that was read ------------------------------
# expect LABEL ACTUAL WANT
expect() {
    if [ "$2" = "$3" ]; then
        pass "$1 = $2"
    else
        fail "$1: got '$2', wanted '$3'"
    fi
}

# expect_has LABEL TEXT NEEDLE — TEXT carries NEEDLE
expect_has() {
    case "$2" in
        *"$3"*) pass "$1 carries '$3'" ;;
        *) fail "$1 does not carry '$3'; it reads: ${2:0:300}" ;;
    esac
}

# json_get JSON PATH — the value at a dotted path (list indexes are numbers); `<missing>` when absent
json_get() {
    python3 -c '
import json, sys
node = json.loads(sys.argv[1])
for key in sys.argv[2].split("."):
    try:
        node = node[int(key)] if isinstance(node, list) else node[key]
    except (KeyError, IndexError, TypeError):
        node = "<missing>"
        break
print(node if not isinstance(node, (dict, list)) else json.dumps(node))
' "$1" "$2"
}

# --- the stub server --------------------------------------------------------------------
start_stub() {
    node "$PROBES/fixtures/stub-api.mjs" "$STUB_LOG" > "$IDROOT/stub.port" 2> "$IDROOT/stub.err" &
    STUB_PID=$!
    local waited=0
    while [ ! -s "$IDROOT/stub.port" ] && [ "$waited" -lt 50 ]; do sleep 0.2; waited=$((waited + 1)); done
    [ -s "$IDROOT/stub.port" ] || { fail "the stub server never printed its port: $(cat "$IDROOT/stub.err")"; return 1; }
    export RINE_API_URL="http://127.0.0.1:$(cat "$IDROOT/stub.port")"
}
stop_stub() { [ -n "$STUB_PID" ] && kill "$STUB_PID" 2>/dev/null; return 0; }

# wire_principal "METHOD /path" — who signed the last such request the stub saw
wire_principal() { grep -F "$1 " "$STUB_LOG" | tail -1 | awk '{print $3}'; }

# --- running the CLI as a session would ---------------------------------------------------
# whoami_json CWD [PROJECT_DIR] — `rine --json whoami` from CWD, with CLAUDE_PROJECT_DIR set when given
whoami_json() {
    (cd "$1" && if [ -n "${2:-}" ]; then CLAUDE_PROJECT_DIR="$2" rine --json whoami 2> /dev/null; else rine --json whoami 2> /dev/null; fi)
}

# bound_entry DIR — the store entry the per-user registry records for DIR, or <missing>
bound_entry() {
    python3 -c '
import json, sys
print(json.load(open(sys.argv[1]))["dirs"].get(sys.argv[2], {}).get("store_entry", "<missing>"))
' "$HOME/.config/rine/bound-dirs.json" "$1"
}

# id_of NAME — the agent id of the store entry NAME
id_of() {
    python3 -c '
import json, sys
print(next(i["agent_id"] for i in json.loads(sys.argv[1])["identities"] if i["name"] == sys.argv[2]))
' "$(cd "$IDROOT/where" && rine --json identity list 2> /dev/null)" "$1"
}

# must LABEL CMD... — a setup step; a failure ends the probe, because every later value would measure nothing
must() {
    local label="$1"
    shift
    if ! "$@" > "$IDROOT/must.out" 2>&1; then
        fail "setup: $label failed: $(tail -3 "$IDROOT/must.out" | tr '\n' ' ')"
        probe_exit
        exit 1
    fi
}

# --- the world ----------------------------------------------------------------------------
setup_world() {
    rm -rf "$IDROOT"
    mkdir -p "$IDROOT/home" "$IDROOT/where" "$IDROOT/NP/sub/dir" "$IDROOT/A/sub/dir" "$IDROOT/B"
    export HOME="$IDROOT/home"
    unset RINE_CONFIG_DIR RINE_OWNER_DIR RINE_AGENT RINE_AGENT_ONLY RINE_MCP_ADMIN RINE_MCP_CONFIRM \
        RINE_ENFORCE_OVERSIGHT RINE_SPEND_POLICY CLAUDE_PROJECT_DIR XDG_CONFIG_HOME
    start_stub || return 1
    trap stop_stub EXIT
    must "the org and its global agent" bash -c "cd '$IDROOT/where' && rine --json onboard --email glob@gmail.com --name Org --slug $ORG_SLUG --agent-name $GLOBAL_AGENT"
    must "git init A" git -C "$IDROOT/A" init -q
    must "first commit in A" git -C "$IDROOT/A" -c user.email=rig@example.invalid -c user.name=rig commit -q --allow-empty -m init
    must "identity new alpha --here" bash -c "cd '$IDROOT/A' && rine --json identity new alpha --here"
    must "identity new bravo" bash -c "cd '$IDROOT/B' && rine --json identity new bravo"
    must "identity bind bravo" bash -c "cd '$IDROOT/B' && rine --json identity bind bravo"
    must "git worktree W" git -C "$IDROOT/A" worktree add -q "$IDROOT/W"
    must "identity new wtree" bash -c "cd '$IDROOT/W' && rine --json identity new wtree"
    must "identity bind wtree" bash -c "cd '$IDROOT/W' && rine --json identity bind wtree"
    ID_ALPHA="$(id_of project.alpha)"; ID_BRAVO="$(id_of bravo)"; ID_WTREE="$(id_of wtree)"
    ID_GLOBAL="$(json_get "$(whoami_json "$IDROOT/where")" agent_id)"
    HANDLE_ALPHA="alpha@$ORG_SLUG.rine.network"
    HANDLE_GLOBAL="$GLOBAL_AGENT@$ORG_SLUG.rine.network"
}
