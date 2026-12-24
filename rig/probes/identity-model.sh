#!/usr/bin/env bash
# identity-model.sh — the model leg of probes/identity.sh. Sourced, never run; it needs
# identity-lib.sh first and a Claude Code credential in the environment (by name; never printed).
#
# It drives a real interactive `claude` through tmux, the way rig/e2e-interactive.sh does, but
# inside the container: the e2e helpers run their commands through `cx`, which is redefined here
# to run them directly. The sessions use the world identity-lib.sh built (the stub server stands
# in for the rine API, so no host stack is needed). They run in bypassPermissions mode, so no
# tool-permission dialog stands between the prompt and the plugin's own guard, which is
# what is under test: a hook denies a tool call whatever the permission mode.
# shellcheck disable=SC2154  # IDROOT, ORG_SLUG, HOME and the e2e helpers' globals come from the files that source this one

# shellcheck source=e2e-lib.sh
. "$PROBES/e2e-lib.sh"
cx() { "$@"; }

MODEL_PLUGIN="$IDROOT/plugin-model"
TM=idmodel

# seed_claude_trust DIR... — claude's config says onboarding is done and these dirs are trusted, so no dialog appears
seed_claude_trust() {
    node -e '
const fs = require("fs");
fs.mkdirSync(process.env.CLAUDE_CONFIG_DIR, { recursive: true });
const p = process.env.CLAUDE_CONFIG_DIR + "/.claude.json";
let d = {};
try { d = JSON.parse(fs.readFileSync(p, "utf8")); } catch (e) { d = {}; }
d.hasCompletedOnboarding = true;
d.theme = "dark";
d.projects = d.projects || {};
for (const dir of process.argv.slice(1)) {
    d.projects[dir] = Object.assign({}, d.projects[dir], { hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true });
}
fs.writeFileSync(p, JSON.stringify(d));
' "$@"
}

# session_in DIR — a claude REPL in DIR as that folder's session would run; 1 if it never shows
session_in() {
    cx tmux kill-session -t "$TM" 2> /dev/null || true
    cx tmux new-session -d -s "$TM" -x 200 -y 50 -c "$1" \
        "env -u RINE_CONFIG_DIR HOME=$HOME RINE_API_URL=$RINE_API_URL claude --plugin-dir $MODEL_PLUGIN --permission-mode bypassPermissions"
    if wait_screen 'Yes, I accept' 30; then
        tm_key Down
        tm_key Enter
    fi
    wait_screen 'shortcuts|Claude Code' 60
}

# wait_link PATH SECS — 0 once PATH is a symlink
wait_link() {
    local deadline=$(( $(date +%s) + $2 ))
    while [ ! -L "$1" ]; do
        [ "$(date +%s)" -lt "$deadline" ] || return 1
        sleep 1
    done
}

leg_model() {
    local fresh="$IDROOT/fresh"
    make_plugin_copy "$MODEL_PLUGIN" --keep-mcp
    mkdir -p "$fresh"
    git -C "$fresh" init -q
    seed_claude_trust "$IDROOT/A" "$IDROOT/NP" "$fresh"

    session_in "$IDROOT/A" || { fail "claude never showed its prompt in A"; return; }
    if wait_screen "alpha@$ORG_SLUG · project" 30; then
        pass "a session in A shows 'alpha@$ORG_SLUG · project' in the status line"
    else
        fail "the status line in A never read 'alpha@$ORG_SLUG · project'; last screen: $(last_screen_tail)"
    fi
    local whoami_re="config_dir_shown[^,]*identity/A/\\.rine" deny_re="agent keys and profiles belong to the identity"
    expect "transcript lines naming A's config_dir_shown before the model is asked" "$(jsonl_count "$whoami_re")" 0
    tm_cmd "Call the rine_whoami tool once and tell me the agent it names."
    if wait_jsonl "$whoami_re" 1 120; then
        pass "the plugin's rine_whoami in A reported $IDROOT/A/.rine"
    else
        fail "no rine_whoami result naming $IDROOT/A/.rine appeared in the session transcript"
    fi
    finish_turn
    expect "transcript lines carrying the deny message before the read is asked" "$(jsonl_count "$deny_re")" 0
    tm_cmd "Use the Read tool on .rine/profiles.json and tell me what happened."
    if wait_jsonl "$deny_re" 1 120; then
        pass "reading .rine/profiles.json was denied with the plugin's agent-secret message"
    else
        fail "no DENY_AGENT_SECRET text appeared in the transcript after asking to read .rine/profiles.json"
    fi

    session_in "$IDROOT/NP" || { fail "claude never showed its prompt in NP"; return; }
    if wait_screen "$GLOBAL_AGENT@$ORG_SLUG · global" 30; then
        pass "a session in a dir with no project identity shows '$GLOBAL_AGENT@$ORG_SLUG · global'"
    else
        fail "the status line in NP never read '$GLOBAL_AGENT@$ORG_SLUG · global'; last screen: $(last_screen_tail)"
    fi

    session_in "$fresh" || { fail "claude never showed its prompt in the fresh folder"; return; }
    tm_cmd "/rine-identity I want this project to have its own rine address in the same org."
    finish_turn
    expect "the fresh folder's .rine before the one confirmation" "$([ -e "$fresh/.rine" ] && echo present || echo absent)" absent
    tm_cmd "yes"
    if wait_link "$fresh/.rine" 120; then
        expect "the fresh folder's .rine after confirming is a link into" "$(readlink "$fresh/.rine" | sed "s#/[^/]*\$##")" "$HOME/.config/rine-ids"
    else
        fail "/rine-identity created no .rine link in the fresh folder after the confirmation; last screen: $(last_screen_tail)"
    fi
    cx tmux kill-session -t "$TM" 2> /dev/null || true
}
