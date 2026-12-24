#!/usr/bin/env bash
# pocket-connector.sh -- Claude Code on our subscription against a pocket agent
# Runs inside the cc-pocket service of compose.cc.yml. The subscription credential is the setup token
# compose passes as CLAUDE_CODE_OAUTH_TOKEN (SPEC_ROUND2 section 7); an API-key route is refused.
#
#   pocket-connector.sh check                       refuse an API-key route; require a subscription credential
#   pocket-connector.sh add                         register the pocket connector and its skill (idempotent)
#   pocket-connector.sh login-begin                 start the connector's OAuth in tmux; print the authorize URL
#   pocket-connector.sh login-finish <redirect url> hand the redirect back; require the connector connected
#   pocket-connector.sh prompt <out file> [<session id>]   one `claude -p` turn, prompt text on stdin
#
# Exit codes: 3 an API-key route is configured, 4 no subscription credential, 5 the connector
# login did not finish, 64 usage. Anything else is the failing command's own code.

set -euo pipefail

CONNECTOR="rine-pocket"
CALLBACK_PORT="47615"
MCP_URL="${POCKET_MCP_URL:-https://pocket.staging.rine.network/pocket/mcp}"
ORIGIN="${MCP_URL%/pocket/mcp}"
TMUX_SESSION="pocket-login"
EXIT_MARK="pocket-login-exit="
WAIT_S="${POCKET_CC_WAIT_S:-60}"
CONFIG_DIR="${CLAUDE_CONFIG_DIR:-$HOME/.claude}"
#: Routes that bill an API account or reach another provider. Presence only; a value is never printed.
KEY_VARS=(ANTHROPIC_API_KEY ANTHROPIC_AUTH_TOKEN ANTHROPIC_BASE_URL
    CLAUDE_CODE_USE_BEDROCK CLAUDE_CODE_USE_VERTEX)

die() { echo "$1" >&2; exit "$2"; }

has_api_key_helper() {
    python3 -I -c 'import json, sys; sys.exit(0 if "apiKeyHelper" in json.load(open(sys.argv[1])) else 1)' "$1"
}

check() {
    local var
    for var in "${KEY_VARS[@]}"; do
        [[ -z "${!var:-}" ]] || die "refused: $var is set; the lane runs on the subscription credential only" 3
    done
    if [[ -f "$CONFIG_DIR/settings.json" ]] && has_api_key_helper "$CONFIG_DIR/settings.json"; then
        die "refused: $CONFIG_DIR/settings.json names an apiKeyHelper" 3
    fi
    local method status
    echo "claude --version: $(claude --version)"
    status="$(claude auth status --json || true)"
    method="$(python3 -I -c 'import json, sys
s = json.loads(sys.stdin.read() or "{}")
print(("true" if s.get("loggedIn") else "false"), s.get("authMethod", "none"))' <<< "$status")"
    echo "auth: loggedIn/authMethod = $method"
    case "$method" in
        "true none" | "true api_key" | "true apiKey" | false*)
            die "no subscription credential: pass CLAUDE_CODE_OAUTH_TOKEN (compose --env-file .env.e2e)" 4 ;;
    esac
}

add() {
    # The skill rine-pocket ships beside the connector, as a user skill (the plugin's own .mcp.json would add a
    # second, production connector); refreshed on every add, since the home volume outlives a run.
    mkdir -p "$CONFIG_DIR/skills"
    cp -r /work/pocket-skills/rine "$CONFIG_DIR/skills/"
    if claude mcp get "$CONNECTOR"; then
        return
    fi
    claude mcp add --scope user --transport http --callback-port "$CALLBACK_PORT" "$CONNECTOR" "$MCP_URL"
}

pane() { tmux capture-pane -p -J -t "$TMUX_SESSION" -S -200; }
pane_tail() { pane | grep -v "^\$" | tail -n 30; }

# Poll the login pane for up to WAIT_S seconds until `grep -E "$1"` matches; print the match.
wait_for_pane() {
    local pattern="$1" hit
    for _ in $(seq 1 "$WAIT_S"); do
        if hit="$(pane | grep -o -E -m1 "$pattern")"; then
            echo "$hit"
            return 0
        fi
        sleep 1
    done
    return 1
}

login_begin() {
    tmux kill-session -t "$TMUX_SESSION" 2> /dev/null || true
    # The command's own exit is marked in the pane, which stays open: the session ending would take the
    # evidence with it.
    tmux new-session -d -s "$TMUX_SESSION" -x 400 -y 50 \
        "claude mcp login $CONNECTOR --no-browser; echo ${EXIT_MARK}\$?; sleep 600"
    wait_for_pane "${ORIGIN//./\\.}/pocket/oauth/authorize\\?[^[:space:]]+" \
        || { pane_tail >&2; die "no authorize URL in the pane after ${WAIT_S}s" 5; }
}

login_finish() {
    local url="${1:?usage: login-finish <redirect url>}" code
    tmux send-keys -t "$TMUX_SESSION" -l "$url"
    tmux send-keys -t "$TMUX_SESSION" Enter
    code="$(wait_for_pane "${EXIT_MARK}[0-9]+" | sed "s/^${EXIT_MARK}//")" \
        || { pane_tail >&2; die "the login did not finish in ${WAIT_S}s" 5; }
    local listed
    listed="$(claude mcp list | grep -E "^$CONNECTOR:" || true)"
    if [[ "$code" != 0 || "$listed" != *Connected* ]]; then
        pane_tail >&2
        die "the connector is not connected after the login (login exit $code): $listed" 5
    fi
    echo "$listed"
    tmux kill-session -t "$TMUX_SESSION" 2> /dev/null || true
}

prompt() {
    local out="${1:?usage: prompt <out file> [<session id>]}" session="${2:-}"
    local resume=()
    [[ -z "$session" ]] || resume=(--resume "$session")
    # `--tools=Skill` removes every other built-in tool (Read, Glob, Grep, Agent and the rest), so an injected
    # message cannot read the credential or a file: the connector's tools remain, and Skill, which only loads an
    # installed skill (the rine skill is how the model learns a dropped connector means "reconnect").
    claude -p --model sonnet --output-format stream-json --verbose --max-turns 8 \
        --tools=Skill --allowedTools="mcp__${CONNECTOR}__*,Skill" "${resume[@]}" > "$out"
}

case "${1:-}" in
    check) check ;;
    add) add ;;
    login-begin) login_begin ;;
    login-finish) shift; login_finish "$@" ;;
    prompt) shift; prompt "$@" ;;
    *) die "usage: pocket-connector.sh check|add|login-begin|login-finish <url>|prompt <out> [<session>]" 64 ;;
esac
