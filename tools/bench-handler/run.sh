#!/bin/sh
# Run on an isolated Linux Docker host. Accepts paths to two handlers and one prebuilt representation map.
set -eu
case "$#" in
  3|4) ;;
  *) echo "Usage: $0 old/site.js new/site.js public/representations.json [server/nginx.conf]" >&2; exit 2 ;;
esac
dir=$(CDPATH= cd -- "$(dirname "$0")" && pwd)
runtime=${NGINX_IMAGE:-sha256:9076356c311a22cf274c1936f9b15ffd47ed707feff1174e3b136779ffedb7a2}
python_image=${PYTHON_IMAGE:-sha256:2893cf9f584f34cfa2d0b8dd6ba9e63dfacd1e1105a304bb4f72317b00f89029}
temp=$(mktemp -d /tmp/onekb-handler-ab.XXXXXX)
name=$(basename "$temp")
cleanup(){ docker rm -f "$name-client" "$name-server" >/dev/null 2>&1 || :; rm -rf -- "$temp"; }
trap cleanup EXIT HUP INT TERM
cp "$1" "$temp/baseline.js"
cp "$2" "$temp/candidate.js"
cp "$3" "$temp/representations.json"
cp "$dir/client.py" "$temp/"
openssl req -x509 -nodes -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -keyout "$temp/key.pem" -out "$temp/cert.pem" -days 1 -subj /CN=tomkimberlin.com -addext subjectAltName=DNS:tomkimberlin.com >/dev/null 2>&1
cat > "$temp/nginx.conf" <<'CONF'
load_module /usr/lib/nginx/modules/ngx_http_js_module.so;
load_module /usr/lib/nginx/modules/ngx_http_headers_more_filter_module.so;
user root;
worker_processes 1;
pid /tmp/nginx.pid;
events { worker_connections 256; }
http {
    access_log off;
    types {}
    default_type "";
    server_tokens off;
    absolute_redirect off;
    more_clear_headers Server;
    js_preload_object onekbRepresentations from /bench/representations.json;
    js_import baseline from /bench/baseline.js;
    js_import candidate from /bench/candidate.js;
    ssl_certificate /bench/cert.pem;
    ssl_certificate_key /bench/key.pem;
    keepalive_requests 1000000;
    server { listen 127.0.0.1:10443 ssl; server_name tomkimberlin.com; location / { js_content baseline.serve; js_header_filter baseline.headers; } }
    server { listen 127.0.0.1:10444 ssl; server_name tomkimberlin.com; location / { js_content candidate.serve; js_header_filter candidate.headers; } }
}
CONF
# The optional configuration benchmarks the deployed static location and its
# fallback on the second listener. Both listeners use the same worker and TLS.
if [ "$#" -eq 4 ]; then
    mkdir "$temp/page"
    pages=$(dirname -- "$3")
    for file in index.html index.html.br index.html.gz index.html.deflate; do
        cp "$pages/$file" "$temp/page/$file"
    done
    awk -v maps="$temp/page-maps.conf" -v locations="$temp/page-locations.conf" '
        /^    map \$http_accept_encoding \$page_coding / { mapping=1; map_count++ }
        mapping { print > maps }
        /^    map \$server_protocol \$page_length / { mapping=0 }
        /^        location = \/ \{/ { location=1; location_count++ }
        location {
            gsub("/srv/current/", "/bench/page/");
            gsub("site\\.", "candidate.");
            print > locations
        }
        /^        location @page_handler / { location=0 }
        END { if (map_count!=1 || location_count!=1 || mapping || location) exit 1 }
    ' "$4"
    sed -e '/^    js_preload_object/i\
    include /bench/page-maps.conf;
' -e 's@server_name tomkimberlin.com; location / { js_content candidate@server_name tomkimberlin.com; include /bench/page-locations.conf; location / { js_content candidate@' "$temp/nginx.conf" > "$temp/native.conf"
    mv "$temp/native.conf" "$temp/nginx.conf"
fi
chmod 755 "$temp"
docker run -d --name "$name-server" --network none --cpuset-cpus "${SERVER_CPU:-8}" --read-only --tmpfs /tmp --tmpfs /var/cache/nginx --tmpfs /var/run --mount "type=bind,src=$temp,dst=/bench,readonly" --entrypoint nginx "$runtime" -c /bench/nginx.conf -g 'daemon off;' >/dev/null
docker run --rm --name "$name-client" --network "container:$name-server" --pid "container:$name-server" --cap-drop ALL --read-only --cpuset-cpus "${CLIENT_CPU:-9}" --mount "type=bind,src=$temp,dst=/bench,readonly" --entrypoint python "$python_image" -B /bench/client.py || { docker logs "$name-server" >&2; exit 1; }
