#!/usr/bin/env bash
# Runs on the server, as root, for the first time and for every new version:
#   sudo bash setup.sh my-name.indiasouthcentral.cloudapp.azure.com
# Needs Debian 13 on a normal (x86_64) machine with 2 GB memory or more.
set -euo pipefail
umask 027

ADDRESS="${1:-}"
HERE="$(cd "$(dirname "$0")" && pwd)"
HOME_DIR=/opt/bakshi-college
DATA=/var/lib/bakshi-college
COPIES=/var/backups/bakshi-college
SETTINGS=/etc/bakshi-college.env
NODE_VERSION=v24.18.0
NODE_SUM=55aa7153f9d88f28d765fcdad5ae6945b5c0f98a36881703817e4c450fa76742
NODE=/opt/node-$NODE_VERSION-linux-x64/bin/node

fail() { echo "STOPPED: $*" >&2; exit 1; }
[ "$(id -u)" = 0 ] || fail "start this with sudo"
[[ "$ADDRESS" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$ ]] || fail "give the web address, for example: sudo bash setup.sh study.example.com"
[ "$(uname -m)" = x86_64 ] || fail "this needs an x86_64 machine"
. /etc/os-release
[ "${ID:-}" = debian ] && [ "${VERSION_ID:-0}" -ge 13 ] || fail "this needs Debian 13"

echo "1/5 Programs"
# A small server gets 2 GB of disk as spare memory, for the moment a PDF is made.
if [ -z "$(swapon --noheadings)" ] && [ ! -e /swapfile ] && [ "$(awk '/MemTotal/ {print $2}' /proc/meminfo)" -lt 3000000 ]; then
  (umask 077; fallocate -l 2G /swapfile) && mkswap /swapfile >/dev/null && swapon /swapfile && echo "/swapfile none swap sw 0 0" >> /etc/fstab
fi
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq --no-install-recommends ca-certificates curl xz-utils caddy chromium chromium-sandbox poppler-utils fonts-noto-core fonts-lmodern unattended-upgrades >/dev/null
printf 'APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";\n' > /etc/apt/apt.conf.d/20auto-upgrades
if [ ! -x "$NODE" ]; then
  work="$(mktemp -d)"
  curl -fsSL -o "$work/node.tar.xz" "https://nodejs.org/dist/$NODE_VERSION/node-$NODE_VERSION-linux-x64.tar.xz"
  echo "$NODE_SUM  $work/node.tar.xz" | sha256sum -c --quiet || fail "the Node download is not the expected file"
  tar -xJf "$work/node.tar.xz" -C /opt --no-same-owner
  chmod -R a+rX "/opt/node-$NODE_VERSION-linux-x64"
  rm -r "$work"
fi

echo "2/5 Folders and settings"
id bakshi >/dev/null 2>&1 || useradd --system --home-dir "$DATA" --shell /usr/sbin/nologin bakshi
install -d -m 755 "$HOME_DIR" "$HOME_DIR/versions"
install -d -m 700 -o bakshi -g bakshi "$DATA" "$COPIES"
if [ ! -f "$SETTINGS" ]; then
  key=""
  if [ -t 0 ]; then read -rsp "Paste the Gemini key from Google's free plan (nothing is shown), then Enter: " key; echo; fi
  install -m 600 /dev/null "$SETTINGS"
  cat > "$SETTINGS" <<END
# After a change: sudo systemctl restart bakshi-college
GEMINI_API_KEY=$key
# free or paid: what the key's project in Google AI Studio is. It decides what students are told.
GEMINI_PLAN=free
# To use Claude: leave the Gemini key empty.
ANTHROPIC_API_KEY=
OWNER_CODE=$(head -c 24 /dev/urandom | base64 | tr '+/' '-_')
SITE_BUDGET_DOLLARS=5
STUDENT_DAY_DOLLARS=0.40
STUDENT_MESSAGES=40
STUDENT_SEARCHES=8
STUDENT_PDFS=3
STUDENT_SCANS=60
END
fi

echo "3/5 This version of the website"
version="$HOME_DIR/versions/$(date +%Y%m%d-%H%M%S)"
mkdir "$version"
cp -r "$HERE/app/." "$version/"
cp "$HERE/backup.mjs" "$version/"
# The class files, when this version brings them: whole and in one step, so nobody meets half of them.
if [ -d "$HERE/class" ]; then
  rm -rf "$DATA/class.new"
  cp -r "$HERE/class" "$DATA/class.new"
  chown -R bakshi:bakshi "$DATA/class.new"
  rm -rf "$DATA/class"
  mv "$DATA/class.new" "$DATA/class"
fi
chmod -R a+rX,go-w "$version"
before="$(readlink "$HOME_DIR/current" || true)"
ln -sfn "$version" "$HOME_DIR/current"

cat > /etc/systemd/system/bakshi-college.service <<END
[Unit]
Description=Bakshi for college
After=network-online.target
Wants=network-online.target

[Service]
User=bakshi
WorkingDirectory=$HOME_DIR/current/college-web
EnvironmentFile=$SETTINGS
Environment=NODE_ENV=production HOSTNAME=127.0.0.1 PORT=3000 HOME=$DATA COLLEGE_DATA_DIR=$DATA PDF_BROWSER=/usr/bin/chromium
ExecStart=$NODE server.js
Restart=always
RestartSec=3
# Only its own data folder can be changed. A PDF that needs too much memory ends, not the website.
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
ReadWritePaths=$DATA
UMask=0077
MemoryMax=80%
OOMPolicy=continue

[Install]
WantedBy=multi-user.target
END
cat > /etc/systemd/system/bakshi-college-backup.service <<END
[Unit]
Description=Daily copy of the study website's data

[Service]
Type=oneshot
User=bakshi
UMask=0077
ExecStart=$NODE $HOME_DIR/current/backup.mjs $DATA $COPIES
END
cat > /etc/systemd/system/bakshi-college-backup.timer <<END
[Timer]
OnCalendar=*-*-* 21:30:00 UTC
Persistent=true

[Install]
WantedBy=timers.target
END

echo "4/5 Secure address"
cat > /etc/caddy/Caddyfile <<END
$ADDRESS {
	request_body {
		max_size 45MB
	}
	header Strict-Transport-Security "max-age=31536000"
	reverse_proxy 127.0.0.1:3000 {
		flush_interval -1
	}
}
END
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 || fail "the address settings are not right"

echo "5/5 Start"
systemctl daemon-reload
systemctl enable -q bakshi-college bakshi-college-backup.timer caddy
systemctl restart bakshi-college bakshi-college-backup.timer
up=""
for _ in $(seq 20); do curl -fs -o /dev/null http://127.0.0.1:3000/login && up=1 && break; sleep 1; done
if [ -z "$up" ]; then
  if [ -n "$before" ]; then ln -sfn "$before" "$HOME_DIR/current"; systemctl restart bakshi-college; fi
  journalctl -u bakshi-college -n 20 --no-pager
  fail "the new version did not start${before:+, the one before is running again}"
fi
systemctl reload-or-restart caddy
# The three newest versions stay, to go back to.
find "$HOME_DIR/versions" -mindepth 1 -maxdepth 1 -type d | sort | head -n -3 | xargs -r rm -r

echo "Ready: https://$ADDRESS"
grep -qE '^(GEMINI|ANTHROPIC)_API_KEY=.' "$SETTINGS" || echo "The key is still missing: sudo nano $SETTINGS"
echo "Your owner account (works once): https://$ADDRESS/join#$(sed -n 's/^OWNER_CODE=//p' "$SETTINGS")"
