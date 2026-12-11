#!/bin/sh
# Build locally, then atomically activate the four static representations.
set -eu
cd "$(dirname "$0")/.."
host=${1:-${ONEKB_SSH_HOST:-}}
if test -z "$host"; then
  printf 'Usage: npm run deploy -- YOUR_SSH_HOST\n' >&2
  exit 2
fi
run=$(mktemp -d "${TMPDIR:-/tmp}/onekb-deploy.XXXXXX")
trap 'rm -rf "$run"' EXIT
trap 'exit 1' HUP INT TERM
# Build from private inputs; another build may replace public/ during upload.
cp index.html build.mjs server/site.js server/nginx.conf "$run/"
mkdir "$run/compression"
for candidate in compression/index.html.br compression/index.html.gz; do
  if test -f "$candidate"; then cp "$candidate" "$run/compression/"; fi
done
(cd "$run"; node build.mjs)
# Compare the files nginx will use with the client snapshot, independently
# of whether those files happen to agree with each other after upload.
manifest=$(
  cd "$run/public" &&
  shasum -a 256 index.html index.html.br index.html.gz index.html.deflate representations.json &&
  cd .. && shasum -a 256 site.js nginx.conf
)
snapshot=$(printf '%s\n' "$manifest" | shasum -a 256)
release=$(date -u +%Y%m%dT%H%M%SZ)-$(shasum -a 256 "$run/index.html" | cut -c1-12)-${run##*/}
base=/mnt/user/appdata/onekb-website
ssh "$host" "mkdir -p '$base/site/releases' '$base/nginx' '$base/backups' && mkdir '$base/site/releases/$release'"
# Keep the handler, representations and configuration in this run's own release.
scp "$run/public/index.html" "$run/public/index.html.br" "$run/public/index.html.gz" "$run/public/index.html.deflate" "$run/public/representations.json" "$run/site.js" "$run/nginx.conf" "$host:$base/site/releases/$release/"
ssh "$host" sh -s -- "$release" "${snapshot%% *}" <<'REMOTE'
set -eu
umask 077
release=$1
base=/mnt/user/appdata/onekb-website
cd "$base"
mkdir -p state
exec 9>state/certificates.lock
flock 9
manifest=$(cd "site/releases/$release" &&
  sha256sum index.html index.html.br index.html.gz index.html.deflate representations.json site.js nginx.conf)
snapshot=$(printf '%s\n' "$manifest" | sha256sum)
if test "${snapshot%% *}" != "$2"; then
  printf 'Uploaded files differ from the local build. No release was activated.\n' >&2
  exit 1
fi
next=nginx/nginx.conf.next-$release
next_link=site/next-$release
rollback_link=site/rollback-$release
activation_started=false
committed=false
cleanup() {
  status=$?
  trap - EXIT
  trap '' HUP INT TERM
  if "$activation_started" && ! "$committed"; then
    if ! rollback; then printf 'Deployment rollback failed; inspect the saved release and configuration.\n' >&2; status=1; fi
  fi
  rm -f "$next" "$next_link" "$rollback_link" "backups/check-$release" "backups/headers-$release"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
sed "s@/srv/current/@/srv/releases/$release/@g" "site/releases/$release/nginx.conf" > "$next"
docker exec onekb-website nginx -t -c "/etc/nginx/${next##*/}"
previous=$(readlink site/current)
cp nginx/nginx.conf "backups/nginx.conf-$release"
printf '%s\n' "$previous" > "backups/previous-$release"
case "$previous" in /*) previous_directory=$previous;; *) previous_directory=site/$previous;; esac
# Only the known exact readiness location is evidence of a generation marker.
# Legacy configurations still get restored and their bodies checked, but cannot
# provide a worker-generation proof.
previous_marker=$(awk '
  /location = \/\.well-known\/onekb-release[[:space:]]*\{/ {
    if (match($0, /return[[:space:]]+200[[:space:]]+"[^"]+"/)) {
      value=substr($0, RSTART, RLENGTH)
      sub(/^return[[:space:]]+200[[:space:]]+"/, "", value)
      sub(/"$/, "", value)
      marker=value; count++
    }
  }
  END { if (count == 1) print marker }
' "backups/nginx.conf-$release")
# Run probes in a subshell so retry/encoding variables cannot change activation state.
verify_release() (
  trap - EXIT HUP INT TERM
  expected_directory=$1
  expected_marker=$2
  accepted_values='br gzip deflate identity'
  # The native location also has a separate, preloaded handler fallback.
  if grep -Fq 'location @page_handler ' nginx/nginx.conf; then
    accepted_values="$accepted_values br;q=1 gzip;q=1 deflate;q=1 identity;q=1"
  fi
  for attempt in 1 2 3 4 5; do
    verified=true
    if test -n "$expected_marker"; then
      expected_ready=$(printf '%s\n200' "$expected_marker")
      if ! ready=$(docker exec onekb-website curl -q -fsS --max-time 2 --noproxy '*' \
        --connect-to tomkimberlin.com:443:127.0.0.1:9443 -w '\n%{http_code}' \
        https://tomkimberlin.com/.well-known/onekb-release) || test "$ready" != "$expected_ready"; then
        sleep 1
        continue
      fi
    fi
    for accepted in $accepted_values; do
      encoding=${accepted%%\;*}
      case "$encoding" in identity) file=index.html;; gzip) file=index.html.gz;; *) file=index.html.$encoding;; esac
      if ! status=$(curl -q -fsS --max-time 20 --noproxy '*' --connect-to tomkimberlin.com:443:192.168.0.2:8443 \
        -H "Accept-Encoding: $accepted" https://tomkimberlin.com/ -D "backups/headers-$release" \
        -o "backups/check-$release" -w '%{http_code}') || test "$status" != 200 || \
        ! cmp -s "backups/check-$release" "$expected_directory/$file"; then verified=false; break; fi
      received_encoding=$(awk '
        /^HTTP\/[0-9.]+[[:space:]]/ { value=""; count=0 }
        tolower($0) ~ /^content-encoding:/ {
          sub(/^[^:]*:[[:space:]]*/, ""); sub(/[[:space:]]*$/, "")
          value=value (count++ ? "\n" : "") tolower($0)
        }
        END { print count ":" value }
      ' "backups/headers-$release")
      expected_encoding=1:$encoding
      if test "$encoding" = identity; then expected_encoding=0:; fi
      if test "$received_encoding" != "$expected_encoding"; then verified=false; break; fi
    done
    if "$verified"; then exit 0; fi
    sleep 1
  done
  exit 1
)
rollback() {
  cp "backups/nginx.conf-$release" nginx/nginx.conf || return 1
  ln -s "$previous" "$rollback_link" || return 1
  mv -Tf "$rollback_link" site/current || return 1
  docker exec onekb-website nginx -s reload || return 1
  if ! verify_release "$previous_directory" "$previous_marker"; then return 1; fi
  if test -z "$previous_marker"; then
    printf 'Previous configuration and page bodies were restored; its worker generation cannot be verified because it has no recognized readiness marker.\n' >&2
    return 1
  fi
}
ln -s "releases/$release" "$next_link"
activation_started=true
mv -Tf "$next_link" site/current
mv "$next" nginx/nginx.conf
docker exec onekb-website nginx -s reload
if ! verify_release "site/releases/$release" "/srv/releases/$release/"; then
  printf 'New page release did not pass readiness and representation checks; rolling back.\n' >&2
  exit 1
fi
committed=true
printf 'Active release: %s\n' "$release"
REMOTE
