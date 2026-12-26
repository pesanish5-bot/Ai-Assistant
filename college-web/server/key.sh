#!/usr/bin/env bash
# On the server: asks for the Gemini key, checks it with Google (a free list of models, no question asked) and starts the website with it.
#   sudo bash key.sh
set -euo pipefail
SETTINGS=/etc/bakshi-college.env
[ "$(id -u)" = 0 ] || { echo "Start this with sudo."; exit 1; }
[ -f "$SETTINGS" ] || { echo "The website is not set up yet."; exit 1; }
while true; do
  read -rsp "Paste the Gemini key (nothing is shown), then Enter: " key; echo
  key="$(tr -d '\r' <<<"$key" | sed 's/^[[:space:]]*//; s/[[:space:]]*$//')"
  [ -n "$key" ] || { echo "Nothing was pasted, nothing is changed."; exit 1; }
  if [[ ! "$key" =~ ^[A-Za-z0-9._-]{30,200}$ ]]; then echo "That is not a key: it has ${#key} letters$([[ "$key" =~ [[:space:]] ]] && echo " and a space in it"). Copy only the key and try again."; continue; fi
  code="$(printf 'header = "x-goog-api-key: %s"\n' "$key" | curl -s -m 20 -o /dev/null -w '%{http_code}' -K - 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1' || true)"
  [ "$code" = 200 ] && break
  case "$code" in 400|401|403) echo "Google does not accept this key (answer $code). Copy it again, or make a new one in AI Studio.";; *) echo "Google could not be asked (answer $code). Try again.";; esac
done
new="$(mktemp "$SETTINGS.XXXXXX")"
{ grep -v '^GEMINI_API_KEY=' "$SETTINGS"; printf 'GEMINI_API_KEY=%s\n' "$key"; } > "$new"
chmod 600 "$new"; mv "$new" "$SETTINGS"
systemctl restart bakshi-college
echo "Google accepts the key. The website uses it now."
