#!/usr/bin/env bash
set -euo pipefail
export PATH="/usr/bin:$PATH"
# Dedicated socket prevents the wall from changing the user's other tmux sessions.
mux() { tmux -L bakshi-agent-wall -f /dev/null "$@"; }
session=bakshi-team
if [[ "${BAKSHI_SHARE_BOARD:-0}" != 1 ]]; then session=bakshi-team-local; fi
script="$(cd -- "$(dirname -- "$0")" && pwd)/$(basename -- "$0")"
format=(-P -F '#{pane_id}')
board=()
if [[ "${BAKSHI_SHARE_BOARD:-0}" == 1 ]]; then board=(--shared-board); fi

case "$1" in
  --pane)
    shift
    if [[ "$(uname -s)" == MSYS* ]]; then
      exec winpty "$BAKSHI_NODE_EXE" "$BAKSHI_ROOM_ENTRY" "$@"
    fi
    exec "$BAKSHI_NODE_EXE" "$BAKSHI_ROOM_ENTRY" "$@"
    ;;
  --attach) exec tmux -L bakshi-agent-wall attach-session -t "=$session" ;;
  --inspect)
    mux list-panes -t "=$session" -F '#{pane_index} #{pane_title} #{pane_left},#{pane_top} #{pane_width}x#{pane_height} dead=#{pane_dead}'
    exit
    ;;
  --prepare) ;;
  *) exit 2 ;;
esac

if mux has-session -t "=$session" 2>/dev/null; then
  # A wall started from another checkout, or from older code, is rebuilt with this one.
  current=$(mux show-environment -t "=$session" BAKSHI_ROOM_ENTRY 2>/dev/null || true)
  version=$(mux show-environment -t "=$session" BAKSHI_ROOM_VERSION 2>/dev/null || true)
  if [[ "${current#BAKSHI_ROOM_ENTRY=}" != "$BAKSHI_ROOM_ENTRY" ]]; then
    echo "Replacing the open wall (it was started from ${current#BAKSHI_ROOM_ENTRY=})."
    mux kill-session -t "=$session"
  elif [[ "${version#BAKSHI_ROOM_VERSION=}" != "${BAKSHI_ROOM_VERSION:-}" ]]; then
    echo "The Agent Room code was updated - restarting the wall with the new version."
    mux kill-session -t "=$session"
  fi
fi
if mux has-session -t "=$session" 2>/dev/null; then
  while read -r pane dead; do
    if [[ "$dead" == 1 ]]; then mux respawn-pane -t "$pane"; fi
  done < <(mux list-panes -t "=$session" -F '#{pane_id} #{pane_dead}')
  exit
fi
first=$(mux new-session -d -x 180 -y 48 "${format[@]}" -s "$session" -n team -e "BAKSHI_NODE_EXE=$BAKSHI_NODE_EXE" -e "BAKSHI_ROOM_ENTRY=$BAKSHI_ROOM_ENTRY" -e "BAKSHI_ROOM_VERSION=${BAKSHI_ROOM_VERSION:-}" -- bash "$script" --pane "${board[@]}" --watch wall-lead)
trap 'mux kill-session -t "=$session" 2>/dev/null || true' ERR
mux set-option -t "$session" pane-border-status top
mux set-option -t "$session" pane-border-format ' #{pane_title} '
mux set-option -t "$session" pane-border-style 'fg=#606c84'
mux set-option -t "$session" pane-active-border-style 'fg=#b8ee53,bold'
mux set-option -t "$session" status-style 'bg=#b8ee53,fg=#152016,bold'
mux set-option -t "$session" status-left ' BAKSHI / TEAM '
mux set-option -t "$session" status-right ' Ctrl-b d detach  |  Ctrl-b z zoom '
mux set-option -t "$session" mouse on
mux set-option -t "$session" remain-on-exit on
mux set-option -t "$session" focus-events on

# Make the lower pane before dividing the top so the feed keeps the full width.
feed=$(mux split-window -d -v -l 26% -t "$first" "${format[@]}" -- bash "$script" --pane "${board[@]}" --feed)
mux select-pane -t "$feed" -T 'Shared feed  /  room>'
mux select-pane -t "$feed" -P 'bg=#111827,fg=#e3edff'
top="$first"
mux select-pane -t "$top" -T 'Codex | Lead'
mux select-pane -t "$top" -P 'bg=#12253f,fg=#e5f0ff'
for lane in '80|wall-plan|Claude|Planner|#3c202b' '75|wall-tests|Codex|Tests|#183a32' '66|wall-verify|Antigravity|Verify|#302543' '50|wall-review|Claude|Review|#40301d'; do
  IFS='|' read -r percent view vendor role background <<< "$lane"
  next=$(mux split-window -d -h -l "$percent%" -t "$top" "${format[@]}" -- bash "$script" --pane "${board[@]}" --watch "$view")
  mux select-pane -t "$next" -T "$vendor · $role"
  mux select-pane -t "$next" -P "bg=$background,fg=#f4f5ff"
  top="$next"
done
mux select-pane -t "$feed"
trap - ERR
