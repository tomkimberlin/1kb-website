#!/bin/bash
# Run on the Linux Docker host with the prepared directory as the only mount.
# Neither listener publishes a port. The packet probe sees only the test network.
set -euo pipefail
umask 077
if [[ $# != 5 ]]; then
    echo "usage: bash $0 FIXTURE NEW_REPORT_DIR SERVER_IMAGE H2_CLIENT H3_CLIENT" >&2
    exit 2
fi
fixture=$(cd "$1" && pwd -P)
test -f "$fixture/plain.conf" && test -f "$fixture/small.conf" || exit 2
mkdir "$2"
cd "$2"
server=$3
h2=$4
h3=$5
docker image inspect --format '{{.Id}}' "$server" "$h2" "$h3" > images.txt
owners=()
cleanup() {
    local id
    for id in "${owners[@]}"; do
        docker logs "$id" > "$id.log" 2>&1 || :
        docker rm -f "$id" >/dev/null
    done
}
trap cleanup EXIT
trap 'exit 1' INT TERM HUP
net=none
base=(--pull=never --cap-drop ALL --security-opt no-new-privileges --read-only
      --mount "type=bind,src=$fixture,dst=/fixture,readonly")
for arm in plain small; do
    id=$(docker run -d "${base[@]}" --network "$net" --user 101:101 \
        --tmpfs /tmp:rw,noexec,nosuid,mode=1777,size=16m \
        --entrypoint nginx "$server" -c "/fixture/$arm.conf" -g 'daemon off;')
    owners+=("$id")
    [[ $net != none ]] || net=container:$id
    for attempt in {1..30}; do
        if docker exec "$id" test -f /tmp/nginx.pid; then break; fi
        sleep .1
    done
    docker exec "$id" test -f /tmp/nginx.pid
done
probe() {
    local client=$1
    shift
    docker run --rm "${base[@]}" --network "$net" --user 101:101 \
        --entrypoint python3 "$client" -B "$@"
}
for port in 8443 8444; do
    args=(--ip 127.0.0.1 --port "$port" --ca /fixture/root.pem)
    expected=(--expected-body /fixture/public/index.html.br)
    probe "$h2" /fixture/verify-http1.py "${args[@]}" "${expected[@]}" \
        --mode patched --compact-headers > "$port-http1.json"
    probe "$h2" /fixture/verify-http2.py "${args[@]}" "${expected[@]}" > "$port-http2.json"
    probe "$h3" /fixture/verify-http3.py "${args[@]}" --public-dir /fixture/public > "$port-http3.json"
    probe "$h2" /fixture/verify-http2-counter.py --port "$port" --ca /fixture/root.pem \
        --public-dir /fixture/public > "$port-counter.json"
done
docker run --rm "${base[@]}" --network "$net" --user 0:0 --cap-add NET_RAW \
    --entrypoint python3 "$h2" -B /fixture/measure-http2-packets.py 9 > tcp.jsonl
probe "$h3" /fixture/verify-http3-credit.py > credit.json
probe "$h3" /fixture/measure-http3-visits.py 7 > udp.jsonl
