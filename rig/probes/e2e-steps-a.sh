#!/usr/bin/env bash
# e2e-steps-a.sh — steps 1..5 of the interactive e2e (rig/e2e-interactive.sh). Sourced by the
# driver after probes/lib.sh and probes/e2e-lib.sh; it defines functions and nothing else (no
# top-level commands, no `set` options). The driver sets the globals these steps read (BOB,
# STATE, TAMPER, SHIMLOG, ...) before any of them runs, so shellcheck cannot see the assignments.
# shellcheck disable=SC2154  # globals are assigned by the driver that sources this file

# --- the texts the steps assert (one regex per variable) ------------------------------
readonly RE_STATUS_LIVE='rine ● alice'
readonly RE_NOT_WOKEN='not woken until you type a prompt'
readonly RE_BAND='◆ rine +[0-9]+ new — [^/]'
readonly RE_NOTIFY='rine notification from the rine plugin, not the user'
# A plugin-started turn leaves three transcript lines (queue-operation, user, last-prompt), the last one late;
# counting lines would count one turn up to three times, so the turn regexes match only its one user record.
readonly RE_USER_TURN='"type":"user",.*'
readonly RE_WAKE="${RE_USER_TURN}rine wake: started by the rine plugin"
readonly RE_TAMPERED='tampered'
readonly RE_TAIL='◆ rine [0-9]+ new — /rine to open'

# agent_state_path FILE — print the rig agent's state FILE (lists.json, ledger.json, lease.json). The plugin keeps
# them per agent, at $STATE/agents/<agentId>/FILE (hooks/lib/refs.ts agentStatePath); the rig has one agent, so
# the single agents/* dir is it. Prints nothing and returns 1 while no agent dir exists yet, and
# returns 2 with a message on stderr when several do (a stale second agent would be read silently).
agent_state_path() {
    local dirs count
    dirs="$(cx find "$STATE/agents" -mindepth 1 -maxdepth 1 -type d 2>/dev/null)"
    count="$(printf '%s' "$dirs" | grep -c .)"
    if [ "$count" -gt 1 ]; then
        echo "e2e: $count agent state dirs under $STATE/agents, expected exactly one: $dirs" >&2
        return 2
    fi
    [ "$count" -eq 1 ] || return 1
    printf '%s/%s\n' "$dirs" "$1"
}

# wait_lists HANDLE WANT SECS — poll the agent's lists.json until the handle's line count reaches
# WANT (1 for "present", 0 for "absent"); 0 on success, 1 at the deadline or when no single agent
# state dir can be found (the cause is printed on stderr).
wait_lists() {
    local handle="$1" want="$2" secs="$3" deadline n file rc
    deadline=$(( $(date +%s) + secs ))
    while :; do
        file="$(agent_state_path lists.json)"
        rc=$?
        [ "$rc" -eq 2 ] && return 1
        if [ "$rc" -eq 0 ]; then
            n="$(cx grep -c "$handle" "$file" 2>/dev/null)"
            n="${n:-0}"
            if [ "$want" = 0 ]; then
                [ "$n" -eq 0 ] && return 0
            else
                [ "$n" -ge "$want" ] && return 0
            fi
        fi
        [ "$(date +%s)" -lt "$deadline" ] || return 1
        sleep 0.5
    done
}

# --- step 1: the status line goes live ------------------------------------------------
step1() {
    if wait_screen "$RE_STATUS_LIVE" 8; then
        pass "status line reads rine ● alice within 8 s of the REPL"
    else
        fail "status line never read rine ● alice within 8 s of the REPL; last screen: $(last_screen_tail)"
    fi
}
# --- step 2: a wake before the first typed prompt is held back ------------------------
step2() {
    tm_cmd "/rine allow add $BOB"
    if wait_lists "$BOB" 1 8; then
        pass "allowlist written to lists.json"
    else
        fail "lists.json never named $BOB within 8 s of /rine allow add"
        return
    fi
    local id
    id="$(bob_send "step2-first")"
    if [ -z "$id" ]; then
        fail "bob could not send step2-first"
        return
    fi
    if wait_screen "$RE_NOT_WOKEN" 15; then
        pass "a wake before the first typed prompt is held back"
    elif wait_debug "$RE_NOT_WOKEN" 5; then
        pass "a wake before the first typed prompt is held back (debug log)"
    else
        fail "no 'not woken until you type a prompt' note on the screen or in the debug log"
    fi
    local wakes
    wakes="$(jsonl_count "$RE_WAKE")"
    if [ "${wakes:-0}" -eq 0 ]; then
        pass "no wake started for a message sent before the first typed prompt"
    else
        fail "a wake started ($wakes) for a message sent before the first typed prompt"
    fi
}
# tail_count — the N of the line under the prompt on LAST_SCREEN, 0 when the line is not there.
tail_count() {
    local n
    n="$(printf '%s\n' "$LAST_SCREEN" | grep -Eo "$RE_TAIL" | head -1 | grep -Eo '[0-9]+')"
    printf '%s\n' "${n:-0}"
}
# fold_tail_check — a prompt submitted with no band key pressed folds the band into the line under the
# prompt; marking the message read in the pane takes it off that line. Runs as the end of step 3, while
# bob is off the allowlist, so the message is announced and not woken. The line counts every folded unread
# entry and the band marks only what it shows: an earlier one the model did not read stays there, so the count must drop by exactly
# one, and the line goes away when it was the last.
fold_tail_check() {
    local id deadline before
    id="$(bob_send "step3-fold")"
    if [ -z "$id" ]; then
        fail "bob could not send step3-fold"
        return
    fi
    if ! wait_screen "$RE_BAND" 20; then
        fail "the band never showed the step3-fold message within 20 s"
        return
    fi
    tm_cmd "Reply with the single word ok."
    if wait_screen "$RE_TAIL" 15; then
        pass "a submit with no band key folds the band into the line under the prompt"
    else
        fail "no '◆ rine N new — /rine to open' under the prompt within 15 s of the submit; last screen: $(last_screen_tail)"
        return
    fi
    finish_turn
    LAST_SCREEN="$(tm_screen)"
    before="$(tail_count)"
    tm_cmd "/rine"
    if ! wait_screen "$PANE_ROW" 15; then
        fail "the pane never showed a '● bob@' row to mark read"
        return
    fi
    sleep 2  # a click in the first moments after the pane draws is not taken
    click_pos "$PANE_ROW" || { fail "no pane row matching '● bob@'"; return; }
    sleep 1
    tm_type e
    tm_key Escape
    deadline=$(( $(date +%s) + 10 ))
    while :; do
        LAST_SCREEN="$(tm_screen)"
        [ "$(tail_count)" -eq $(( before - 1 )) ] && break
        [ "$(date +%s)" -lt "$deadline" ] || break
        sleep 0.5
    done
    if [ "$(tail_count)" -ne $(( before - 1 )) ]; then
        fail "the line under the prompt read $before new and $(tail_count) new 10 s after one message was marked read"
    elif [ "$before" -eq 1 ]; then
        pass "marking the message read takes the line under the prompt away"
    else
        pass "marking the message read drops the line under the prompt from $before new to $(( before - 1 ))"
    fi
}
# --- step 3: a non-allowlisted message gives a notify row -----------------------------
step3() {
    tm_cmd "Reply with the single word ok."
    if ! finish_turn; then
        fail "turn did not finish"
        return
    fi
    pass "a typed prompt completed"
    tm_cmd "/rine allow remove $BOB"
    if wait_lists "$BOB" 0 8; then
        pass "allowlist removal written to lists.json"
    else
        fail "lists.json still named $BOB 8 s after /rine allow remove"
        return
    fi
    local id
    id="$(bob_send "step3-notify")"
    if [ -z "$id" ]; then
        fail "bob could not send step3-notify"
        return
    fi
    if wait_screen "$RE_BAND" 20; then
        pass "band shows the new message"
    else
        fail "the band never showed '◆ rine N new — names' within 20 s"
    fi
    if wait_jsonl "$RE_NOTIFY" 1 20 && [ "$(jsonl_count "$id")" -ge 1 ]; then
        pass "notify row with the message id is in the session transcript"
    else
        fail "no notify row carrying $id in the session transcript within 20 s"
    fi
    # Focus the band while it is still above the prompt, then the letter hotkey `m` (Mark read) so it clears:
    # the next prompt submit folds the band into the line under the prompt.
    tm_key C-x
    tm_key Tab
    tm_type m
    tm_key Escape
    tm_cmd "Which rine message id did you just get notified about? Answer with the id."
    finish_turn
    if wait_screen "${id:0:8}" 5; then
        pass "the model's answer showed the message id"
    else
        info "soft check: the model's answer did not show the id"
    fi
    fold_tail_check
}
# --- step 4: an allowlisted idle message wakes Claude ---------------------------------
step4() {
    tm_cmd "/rine allow add $BOB"
    if wait_lists "$BOB" 1 8; then
        pass "allowlist written to lists.json"
    else
        fail "lists.json never named $BOB within 8 s of /rine allow add"
        return
    fi
    local before id
    before="$(jsonl_count "$RE_WAKE")"
    id="$(bob_send "step4-wake")"
    if [ -z "$id" ]; then
        fail "bob could not send step4-wake"
        return
    fi
    if wait_jsonl "$RE_WAKE" "$((before + 1))" 60; then
        pass "idle allowlisted message started a turn with no input"
    else
        fail "no wake started within 60 s for an idle allowlisted message"
        return
    fi
    STEP4_WAKE_AT="$(date +%s)"
    finish_turn
}
# --- step 5: an unverifiable message does not wake ------------------------------------
step5() {
    local now elapsed
    now="$(date +%s)"
    elapsed=$(( now - ${STEP4_WAKE_AT:-$now} ))
    if [ "$elapsed" -lt 35 ]; then
        sleep "$((35 - elapsed))"
    fi
    cx touch "$TAMPER"
    cx rm -f "$SHIMLOG"
    local before id
    before="$(jsonl_count "$RE_WAKE")"
    id="$(bob_send "step5-tampered")"
    if [ -z "$id" ]; then
        cx rm -f "$TAMPER"
        fail "bob could not send step5-tampered"
        return
    fi
    local deadline n
    deadline=$(( $(date +%s) + 20 ))
    n=0
    while :; do
        n="$(cx grep -c "$RE_TAMPERED" "$SHIMLOG" 2>/dev/null)"
        n="${n:-0}"
        [ "$n" -ge 1 ] && break
        [ "$(date +%s)" -lt "$deadline" ] || break
        sleep 0.5
    done
    if [ "$n" -ge 1 ]; then
        pass "the plugin verified through the tampered read"
    else
        fail "the instrument is a suspect: the shim never saw a read"
    fi
    sleep 20
    local after
    after="$(jsonl_count "$RE_WAKE")"
    if [ "${after:-0}" -eq "${before:-0}" ]; then
        pass "no wake for an unverifiable message"
    else
        fail "a wake started for an unverifiable message ($before -> $after)"
    fi
    cx rm -f "$TAMPER"
}
