#!/bin/sh
# Collect three rounds from the Linux measurement host. The directory is private.
set -eu
: "${1:?usage: sh tools/collect-gallery.sh NEW_DIRECTORY}"
umask 077
probe=$(cd "$(dirname "$0")" && pwd)/compare-gallery.py
case ${2:-} in
  '') set -- "$1" ;;
  --own) set -- "$1" --urls https://tomkimberlin.com/ ;;
  *) echo 'usage: sh tools/collect-gallery.sh NEW_DIRECTORY [--own]' >&2; exit 2 ;;
esac
mkdir "$1"
out=$(cd "$1" && pwd)
shift
image=$(docker image inspect -f '{{.Id}}' "${GALLERY_IMAGE:-onekb-gallery:20261022b}")
printf '%s\n' "$image" > "$out/image.txt"
cp "$probe" "$out/probe.py"
sha256sum "$out/probe.py" | cut -d' ' -f1 > "$out/probe-sha256.txt"
date -u +%FT%TZ > "$out/started-at.txt"
docker inspect -f '{{.Image}}' onekb-website > "$out/runtime-before.txt"
for round in 1 2 3; do
  if test "$round" -gt 1; then sleep 1; fi
  dir="$out/round-$round"
  mkdir "$dir"
  # A peer can be offline. Keep its error and attempt the remaining rounds.
  if ! docker run --rm --network host --cap-drop ALL --cap-add NET_RAW \
      --security-opt no-new-privileges --read-only --tmpfs /tmp:rw,noexec,nosuid,size=16m \
      -v "$out/probe.py:/probe.py:ro" -v "$dir:/out" "$image" \
      --out /out --port "$((${GALLERY_PORT:-47430} + 10 * round))" "$@"; then
    test -s "$dir/results.json" || exit 1
  fi
done
docker inspect -f '{{.Image}}' onekb-website > "$out/runtime-after.txt"
cmp "$out/runtime-before.txt" "$out/runtime-after.txt"
