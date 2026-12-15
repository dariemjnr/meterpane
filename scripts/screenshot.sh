#!/bin/sh
# Takes a screenshot of a running meterpane for the README, using
# headless Chrome or Chromium. CI runs this and uploads the picture.
#
#   sh scripts/screenshot.sh docs/screenshot.png
set -eu

out=${1:-docs/screenshot.png}
port=${PORT:-7651}
chrome=${CHROME:-}
if [ -z "$chrome" ]; then
	for c in google-chrome google-chrome-stable chromium chromium-browser; do
		if command -v "$c" >/dev/null 2>&1; then
			chrome=$c
			break
		fi
	done
fi
if [ -z "$chrome" ]; then
	echo "screenshot.sh: no Chrome or Chromium found; set CHROME" >&2
	exit 1
fi

node bin/meterpane.js --port "$port" --interval 1 &
server=$!
trap 'kill $server 2>/dev/null || true' EXIT INT TERM

# Give the graphs some history, with a few bursts of CPU work so they
# aren't flat lines.
for burst in 1 2 3; do
	sleep 8
	node -e 'const end = Date.now() + 4000; while (Date.now() < end) {}' &
	node -e 'const end = Date.now() + 4000; while (Date.now() < end) {}' &
	wait $!
done
sleep 10

mkdir -p "$(dirname "$out")"
"$chrome" --headless=new --disable-gpu --hide-scrollbars --no-first-run \
	--window-size=1200,860 --force-device-scale-factor=1 \
	--virtual-time-budget=5000 \
	--screenshot="$out" "http://127.0.0.1:$port/"
echo "wrote $out"
