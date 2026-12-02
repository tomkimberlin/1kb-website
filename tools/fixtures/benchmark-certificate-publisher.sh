#!/bin/bash
# Run on a Linux Docker host with OpenSSL 3, nsenter and a local nginx image.
# Supply the original and new publisher scripts. All keys are generated here.
set -euo pipefail
if [[ $# != 3 ]]; then
    echo "Usage: $0 BEFORE_SCRIPT AFTER_SCRIPT LOCAL_NGINX_IMAGE" >&2
    exit 2
fi
image=$3
dir=$(mktemp -d /tmp/onekb-publisher-benchmark.XXXXXX)
container=
cleanup() {
    if [[ -n $container ]]; then docker rm -f "$container" >/dev/null || true; fi
    rm -rf -- "$dir"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
cp "$1" "$dir/before.sh"
cp "$2" "$dir/after.sh"
cd "$dir"
umask 077
mkdir -p pki tls/current blocked
cd pki
openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-384 -out root.key 2>/dev/null
openssl req -new -x509 -key root.key -subj '/CN=OneKB Poll Test Root' -days 9 -addext basicConstraints=critical,CA:TRUE -addext keyUsage=critical,keyCertSign,cRLSign -out root.crt 2>/dev/null
openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-384 -out upper.key 2>/dev/null
openssl req -new -key upper.key -subj '/C=US/O=OneKB Poll Test/CN=Upper Issuing CA' -out upper.req 2>/dev/null
printf 'basicConstraints=critical,CA:TRUE,pathlen:1\nkeyUsage=critical,keyCertSign,cRLSign\n' >upper.ext
openssl x509 -req -in upper.req -CA root.crt -CAkey root.key -set_serial 3 -days 8 -extfile upper.ext -out upper.crt 2>/dev/null
openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-384 -out issuer.key 2>/dev/null
openssl req -new -key issuer.key -subj '/CN=OneKB Poll Test Issuer' -out issuer.req 2>/dev/null
printf 'basicConstraints=critical,CA:TRUE,pathlen:0\nkeyUsage=critical,keyCertSign,cRLSign\n' >issuer.ext
openssl x509 -req -in issuer.req -CA upper.crt -CAkey upper.key -set_serial 2 -days 8 -extfile issuer.ext -out issuer.crt 2>/dev/null
n=10
for host in tomkimberlin.com www.tomkimberlin.com tom.kimberlin.net; do
 n=$((n+1))
 openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out "$host.key" 2>/dev/null
 openssl req -new -key "$host.key" -subj "/CN=$host" -out "$host.req" 2>/dev/null
 printf 'basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth\nsubjectAltName=DNS:%s\n' "$host" >"$host.ext"
 openssl x509 -req -in "$host.req" -CA issuer.crt -CAkey issuer.key -set_serial "$n" -days 7 -extfile "$host.ext" -out "$host.leaf" 2>/dev/null
 { cat "$host.leaf"; printf '\n'; cat issuer.crt; printf '\n'; cat upper.crt; } >"$host.crt"
 cp "$host.crt" "$host.key" ../tls/current/
done
cat /etc/ssl/certs/ca-certificates.crt root.crt >trust.pem
cd ..
for side in before after; do
 base="$PWD/site-$side"
 mkdir -p "$base/acme" "$base/tls/releases/current" "$base/state" "$base/bin"
 for host in tomkimberlin.com www.tomkimberlin.com tom.kimberlin.net; do
  cp "pki/$host.crt" "$base/acme/$host-issued.crt"; cp "pki/$host.key" "$base/acme/$host-issued.key"
  cp "pki/$host.crt" "pki/$host.key" "$base/tls/releases/current/"
 done
 ln -s releases/current "$base/tls/current"
 cat "$base/tls/current/tomkimberlin.com.crt" "$base/tls/current/www.tomkimberlin.com.crt" "$base/tls/current/tom.kimberlin.net.crt" | sha256sum | cut -d' ' -f1 >"$base/state/certificate-fingerprint"
 sed -e "s@/mnt/user/appdata/onekb-website@$base@g" -e "s@/etc/ssl/certs/ca-certificates.crt@$PWD/pki/trust.pem@g" -e 's/192.168.0.2:8443/127.0.0.1:8443/g' "$side.sh" >"$side.run"
done
printf '%s\n' 'user root;' 'worker_processes 1;' 'pid /tmp/nginx.pid;' 'error_log /dev/stderr warn;' 'events {}' 'http { access_log off;' >nginx.conf
for host in tomkimberlin.com www.tomkimberlin.com tom.kimberlin.net; do
 printf 'server { listen 127.0.0.1:8443 ssl; server_name %s; ssl_certificate /test/tls/current/%s.crt; ssl_certificate_key /test/tls/current/%s.key; location / { return 200; } }\n' "$host" "$host" "$host" >>nginx.conf
done
printf '}\n' >>nginx.conf

# The scripts under test can use only the disposable release tree and listener.
# A mistaken reload must fail locally, including when a measurement is interrupted.
for side in before after; do
    grep -Fxq "base=$dir/site-$side" "$side.run"
    if grep -Fq '/mnt/user/appdata/onekb-website' "$side.run" || grep -Fq '192.168.0.2:8443' "$side.run"; then exit 1; fi
done
printf '%s\n' '#!/bin/sh' 'echo "Unexpected Docker call in benchmark" >&2' 'exit 1' >blocked/docker
chmod 700 blocked/docker
server_cpu=()
client_cpu=()
if [[ -n ${PUBLISHER_SERVER_CPU:-} ]]; then server_cpu=(--cpuset-cpus "$PUBLISHER_SERVER_CPU"); fi
if [[ -n ${PUBLISHER_CLIENT_CPU:-} ]]; then client_cpu=(taskset -c "$PUBLISHER_CLIENT_CPU"); fi
container=$(docker run -d --pull=never --name "${dir##*/}" --network none "${server_cpu[@]}" --read-only --tmpfs /tmp --tmpfs /var/cache/nginx --tmpfs /var/run \
    --mount "type=bind,src=$dir/nginx.conf,dst=/test/nginx.conf,readonly" \
    --mount "type=bind,src=$dir/tls/current,dst=/test/tls/current,readonly" \
    --entrypoint nginx "$image" -c /test/nginx.conf -g 'daemon off;')
pid=$(docker inspect --format '{{.State.Pid}}' "$container")
nsenter -t "$pid" -n "${client_cpu[@]}" env PATH="$dir/blocked:$PATH" bash -se <<'RUN'
set -euo pipefail
for side in before after; do sh "$side.run"; done
TIMEFORMAT='%U %S %R'
echo 'build user_seconds system_seconds elapsed_seconds (12 polls per row)'
for pair in 'after before' 'before after' 'before after' 'after before' 'after before' 'before after' 'after before'; do
    for side in $pair; do
        timing=$({ time for ((i=0;i<12;i++)); do sh "$side.run"; done; } 2>&1)
        printf '%s %s\n' "$side" "$timing"
    done
done
if command -v strace >/dev/null; then
    for side in before after; do
        mkdir "$side.trace"
        strace -ff -qq -s 420 -e trace=execve,openat -o "$side.trace/pid" sh "$side.run"
        # Per-process files keep each syscall and result on the same line.
        awk -v root="$PWD/site-$side/" '
            /^execve\(/ && / = 0$/ { execs++; if ($0 ~ /^execve\("[^"]*\/openssl"/) ssl++ }
            /^openat\(/ && index($0,root) && /O_WRONLY/ && / = [0-9]+$/ { writes++ }
            END { printf "%s: %d execs, %d OpenSSL, %d write opens under fixture root\n",root,execs,ssl,writes }
        ' "$side.trace/"*
    done
fi
RUN
