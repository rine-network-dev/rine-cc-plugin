#!/usr/bin/env bash
# e2e-steps-d.sh — steps 14..18 of the interactive e2e (rig/e2e-interactive.sh): read marking outside the pane,
# and the wake spacing and hourly cap holding a wake rather than dropping it. Sourced by the driver after
# probes/lib.sh, probes/e2e-lib.sh and the other step files; it defines functions and nothing else. The driver sets
# the globals these steps read (BOB, STATE, DEBUG_LOG, ...) before any of them runs.
# shellcheck disable=SC2154  # globals are assigned by the driver that sources this file

# --- the texts these steps assert (one regex per variable) ----------------------------
readonly MCP_CALL='"name":"mcp__plugin_rine_rine__'
readonly BASH_CALL='"name":"Bash","input":\{"command":"'
readonly PERMISSION='Do you want to proceed'
readonly SPACING_HOLD='rine: wake held, about [0-9]+ s'
readonly CAP_HOLD='rine: wake limit reached \(12 an hour\), next wake about [0-9]{2}:[0-9]{2}'
readonly DROPPED='wake dropped'

# agent_json FILE EXPR [ARG] — evaluate the Python expression EXPR over the rig agent's sealed state FILE (its body
# is the JSON after the digest line) as `d`, with `arg` and `now_ms` bound; print the result.
agent_json() {
    local file
    file="$(agent_state_path "$1")" || return 1
    cx python3 -c 'import json, sys, time
d = json.loads(open(sys.argv[1]).read().split("\n", 1)[1]); arg = sys.argv[3]; now_ms = time.time() * 1000
print(eval(sys.argv[2]))' "$file" "$2" "${3:-}" 2>/dev/null
}

# ledger_field ID FIELD — that message's FIELD in the ledger, "absent" when the ledger has no entry for it.
ledger_field() {
    agent_json ledger.json 'next((e.get(arg.split()[1]) for e in d["entries"] if e["id"] == arg.split()[0]), "absent")' "$1 $2"
}

# wait_ledger ID STATE SECS — 0 once that message's ledger entry reads STATE (unread / read).
wait_ledger() {
    local deadline=$(( $(date +%s) + $3 ))
    until [ "$(ledger_field "$1" state)" = "$2" ]; do
        [ "$(date +%s)" -lt "$deadline" ] || return 1
        sleep 0.5
    done
}

# hour_wakes — the wake stamps of the rolling hour in the lease, the record the plugin's limits read.
hour_wakes() { agent_json lease.json 'len([w for w in d["wakes"] if now_ms - w < 3600000])'; }

# sleep_spacing — wait until the 30 s spacing since the newest wake in the lease is over (5 s of slack).
sleep_spacing() {
    local left
    left="$(agent_json lease.json 'max(0, int((max(d["wakes"] or [0]) + 35000 - now_ms) / 1000) + 1)')"
    [ "${left:-0}" -gt 0 ] && sleep "$left"
    return 0
}

# finish_approving — finish_turn, answering Yes to each Bash permission prompt the turn raises (as a person would).
finish_approving() {
    local deadline=$(( $(date +%s) + 90 )) quiet=0
    while :; do
        LAST_SCREEN="$(tm_screen)"
        if grep -q "$PERMISSION" <<<"$LAST_SCREEN"; then
            tm_key Enter; quiet=0; sleep 1
        elif grep -q 'esc to interrupt' <<<"$LAST_SCREEN"; then
            quiet=0
        else
            quiet=$(( quiet + 1 )); [ "$quiet" -ge 2 ] && return 0
        fi
        [ "$(date +%s)" -lt "$deadline" ] || return 1
        sleep 0.5
    done
}

# unread_from_bob TEXT — bob sends TEXT while off the allowlist; print its id once the ledger holds it unread. Its
# notify row reaches the model with the request typed next, as it does for a person, so the request must not read as
# the row's own last line.
unread_from_bob() {
    local id
    id="$(bob_send "$1")" || return 1
    wait_ledger "$id" unread 20 || return 1
    printf '%s\n' "$id"
}

# ask_call PROMPT CALL_REGEX — type PROMPT, wait for the tool call it names in the transcript, finish the turn.
ask_call() {
    tm_cmd "$1"
    wait_jsonl "$2" 1 90 || return 1
    finish_approving
}

# --- step 14: rine_read with `id` marks the message read ---------------------------
step14() {
    tm_cmd "/rine allow remove $BOB"
    wait_lists "$BOB" 0 8 || { fail "lists.json still named $BOB 8 s after /rine allow remove"; return; }
    local id
    id="$(unread_from_bob "step14-read-alias")" || { fail "step14-read-alias never sat unread in the ledger within 20 s"; return; }
    if ! ask_call "Call the rine_read tool exactly once, passing only the parameter named id (not message_id) set to $id. Make no other tool call, then say done." \
        "${MCP_CALL}rine_read\",\"input\":\\{\"id\":\"$id\"\\}"; then
        fail "the model made no rine_read call with id alone set to $id"; return
    fi
    pass "the model called rine_read with id alone"
    if wait_ledger "$id" read 15; then pass "rine_read with id marked $id read in the ledger"; else fail "$id still $(ledger_field "$id" state) 15 s after rine_read with id"; fi
}

# --- step 15: a shell `rine read <id>` marks read; `--peek` does not -----------------
step15() {
    local id
    id="$(unread_from_bob "step15-shell-read")" || { fail "step15-shell-read never sat unread in the ledger within 20 s"; return; }
    if ! ask_call "Run exactly this shell command with the Bash tool and nothing else, then say done: rine read $id --peek" \
        "${BASH_CALL}rine read $id --peek\""; then
        fail "the model ran no 'rine read $id --peek'"; return
    fi
    sleep 5
    if [ "$(ledger_field "$id" state)" = unread ]; then pass "rine read --peek leaves the message unread"; else fail "rine read --peek marked $id $(ledger_field "$id" state)"; fi
    if ! ask_call "Run exactly this shell command with the Bash tool and nothing else, then say done: rine read $id" \
        "${BASH_CALL}rine read $id\"[,}]"; then
        fail "the model ran no 'rine read $id'"; return
    fi
    if wait_ledger "$id" read 15; then pass "a shell rine read whose output shows the message marks it read"; else fail "$id still $(ledger_field "$id" state) 15 s after 'rine read $id'"; fi
}

# --- step 16: rine_thread showing a verified received turn marks that message read -----
step16() {
    local id conv
    id="$(unread_from_bob "step16-thread")" || { fail "step16-thread never sat unread in the ledger within 20 s"; return; }
    conv="$(ledger_field "$id" conversationId)"
    [ -n "$conv" ] && [ "$conv" != absent ] && [ "$conv" != None ] || { fail "the ledger entry for $id names no conversation"; return; }
    if ! ask_call "Call the rine_thread tool exactly once with conversation_id $conv and limit 100. Make no other tool call, then say done." \
        "${MCP_CALL}rine_thread\",\"input\":\\{[^}]*\"conversation_id\":\"$conv\""; then
        fail "the model made no rine_thread call for $conv"; return
    fi
    if wait_ledger "$id" read 15; then pass "rine_thread showing the verified turn marked $id read"; else fail "$id still $(ledger_field "$id" state) 15 s after rine_thread"; fi
}

# --- step 17: a second wake inside 30 s is held, then wakes once the spacing passes ----
step17() {
    tm_cmd "/rine allow add $BOB"
    wait_lists "$BOB" 1 8 || { fail "lists.json never named $BOB within 8 s of /rine allow add"; return; }
    wait_idle 60; sleep_spacing
    local before woke id
    before="$(jsonl_count "$RE_WAKE")"
    bob_send "step17-first" >/dev/null || { fail "bob could not send step17-first"; return; }
    wait_jsonl "$RE_WAKE" $(( before + 1 )) 60 || { fail "no wake for step17-first within 60 s"; return; }
    woke="$(date +%s)"
    finish_turn
    [ $(( $(date +%s) - woke )) -le 20 ] || { fail "the woken turn took $(( $(date +%s) - woke )) s, too long to land a second message inside the 30 s spacing"; return; }
    id="$(bob_send "step17-second")" || { fail "bob could not send step17-second"; return; }
    if wait_screen "$SPACING_HOLD" 15 || wait_debug "$SPACING_HOLD" 5; then pass "a message inside the spacing shows 'rine: wake held, about N s'"; else fail "no 'wake held, about N s' toast within 20 s of step17-second"; fi
    sleep $(( woke + 25 - $(date +%s) > 0 ? woke + 25 - $(date +%s) : 0 ))
    if [ "$(jsonl_count "$RE_WAKE")" -eq $(( before + 1 )) ]; then pass "no wake inside the 30 s spacing"; else fail "a wake started inside the 30 s spacing"; fi
    if wait_jsonl "$RE_WAKE" $(( before + 2 )) 60; then pass "the held message woke Claude once the spacing passed ($(( $(date +%s) - woke )) s after the first wake)"; else fail "the held step17-second never woke Claude within 85 s of the first wake"; fi
    finish_turn
    if wait_debug "$DROPPED" 1; then fail "the debug log shows a dropped wake"; else pass "nothing was dropped"; fi
}

# --- step 18 (--with-cap): after 12 wakes in the hour the 13th is held, not dropped ----
step18() {
    session_start e4 || { fail "the cap session never reached the REPL"; return; }
    wait_screen "$RE_STATUS_LIVE" 60 || { fail "no 'rine ● alice' in the cap session"; return; }
    tm_cmd "/rine allow add $BOB"; tm_cmd "/rine preview off"; sleep 2
    tm_cmd "Reply with the single word ok."; finish_turn  # wakes start after the first typed prompt
    local n before id want
    while n="$(hour_wakes)" && [ "${n:-0}" -lt 12 ]; do
        sleep_spacing
        before="$(jsonl_count "$RE_WAKE")"
        bob_send "step18-wake-$(( n + 1 ))" >/dev/null || { fail "bob could not send wake $(( n + 1 ))"; return; }
        wait_jsonl "$RE_WAKE" $(( before + 1 )) 60 || { fail "wake $(( n + 1 )) of 12 never started within 60 s"; return; }
        finish_turn
    done
    [ "${n:-0}" -eq 12 ] || { fail "the lease could not be read for the hour's wakes (read '$n')"; return; }
    pass "12 wakes in the rolling hour (lease)"
    sleep_spacing
    want="$(agent_json lease.json 'time.strftime("%H:%M", time.localtime((sorted(d["wakes"])[-12] + 3600000) / 1000))')"
    before="$(jsonl_count "$RE_WAKE")"
    id="$(bob_send "step18-capped")" || { fail "bob could not send step18-capped"; return; }
    if wait_screen "$CAP_HOLD" 20 || wait_debug "$CAP_HOLD" 5; then pass "the 13th shows 'rine: wake limit reached (12 an hour), next wake about HH:MM'"; else fail "no 'wake limit reached (12 an hour)' toast within 25 s"; fi
    if grep -Eq "next wake about $want" <<<"$LAST_SCREEN" || wait_debug "next wake about $want" 1; then pass "the toast names $want, an hour after the oldest of the 12"; else fail "the cap toast does not name $want"; fi
    sleep 45
    if [ "$(jsonl_count "$RE_WAKE")" -eq "$before" ]; then pass "the 13th stays held: no wake in 45 s"; else fail "a wake started past the 12-an-hour cap"; fi
    if [ "$(ledger_field "$id" state)" = unread ]; then pass "the held message is still in the ledger, unread"; else fail "the held message reads '$(ledger_field "$id" state)' in the ledger"; fi
    if wait_debug "$DROPPED" 1; then fail "the debug log shows a dropped wake"; else pass "nothing was dropped"; fi
    info "the held wake an hour later is not measured here"
    session_stop e4
}
