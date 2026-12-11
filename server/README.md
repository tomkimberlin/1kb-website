# Hosting

Configuration and scripts for nginx on an Unraid/Docker host, with Cloudflare providing DNS only. The [Dockerfile](Dockerfile) pins nginx, OpenSSL and the required modules. See [delivery settings](../TRANSPORT.md) for the protocol patches and what their tests cover.

## Prepare an installation

Start with an existing Linux/Docker host, initial page release, nginx configuration and certificates.

The deploy client needs Node.js 22+ with npm, `sh`, SSH/SCP and `shasum`; public verification needs curl with HTTP/2. The runtime image needs curl with CA trust for its existing private TLS listener. The host needs curl, OpenSSL, `/etc/ssl/certs/ca-certificates.crt`, `flock`, `timeout` and GNU utilities (`mv -T`, `readlink -f`, `stat`, `sha256sum`). DNS updates also need Bash and jq.

Adapt these installation-specific values:

| Setting | Files |
| --- | --- |
| Domains and redirects | [nginx.conf](nginx.conf), [site.js](site.js) |
| Paths, LAN address, ports, container/image names | [start.sh](start.sh), [deploy.sh](deploy.sh), [Unraid template](unraid-template.xml) |
| Certificate paths, hostnames, container/optimizer names | [publish-certificates.sh](publish-certificates.sh), [cache-certificates.sh](cache-certificates.sh) |
| Cloudflare zones and record IDs | [update-dns.sh](update-dns.sh) |
| Verification targets | [verify.mjs](verify.mjs), [verify-alias.mjs](verify-alias.mjs) |

Defaults are `/mnt/user/appdata/onekb-website`, LAN address `192.168.0.2` and container `onekb-website`. Deployment and certificate scripts hardcode the container name; startup overrides alone do not update them.

Under the base directory, `nginx/nginx.conf` is active configuration; `site/releases/` and `tls/releases/` hold immutable releases with `current` symlinks. `acme/` holds renewal state, `tls/compressed/` optional certificate encodings, `bin/` host scripts, `state/` locks and `backups/` rollback records.

Forward public 80 to host TCP 8080 and 443 to TCP/UDP 8443; keep listener 9443 internal and DNS unproxied. Site/configuration/TLS mounts are read-only; ACME state is writable. Unraid autostart is separate from Docker's `restart=unless-stopped`.

## Deploy a page

Commit and push finished website changes, then run from the repository root with the configured SSH hostname or alias:

```sh
npm run deploy -- YOUR_SSH_HOST
npm run build
npm run verify:live -- --public-pages
npm run verify:alias -- --public-pages
```

The deployment builds a private snapshot containing four bodies, `representations.json`, `site.js` and `nginx.conf`. It uploads those seven files to a new release directory. Under the certificate lock, it compares their SHA-256 manifest with the local snapshot before testing nginx. After activation and reload it requires the exact release marker over the existing private TLS listener and checks all four bodies and encodings through each active serving path. If a check fails, it restores and verifies the previous worker generation. Legacy configurations without a readiness marker report that generation cannot be verified. The private ACME vhost must have a valid trusted certificate for readiness to pass. Server images and host scripts need separate activation.

Both December 11 page releases used the same running image. The [accessibility change](../measurements/deployment-20261211-reflow.json) updated the HTML. The [389 B release](../measurements/deployment-20261211-brotli.json) changed only the Brotli file and its preload entry. An [offline check](../measurements/audit-20261211-local.json) appended one byte to each upload in turn. The new check stopped all seven attempts before activation. The former fixture accepted all seven because the simulated server and its reference files came from the same upload.

Deployment leaves local `public/` unchanged; the subsequent build refreshes it for [public verification](../TRANSPORT.md#verification). Keep the checkout consistent with the deployed snapshot. A fresh query such as `?v=RELEASE_ID` bypasses the one-day browser cache. Offline deployment regressions: `python3 tools/test_deployment.py`.

## Build and deploy

Build images on the Docker host with fresh tags:

```sh
release_tag=YOUR_NEW_RELEASE_TAG
docker build -t "onekb-nginx:$release_tag" -f server/Dockerfile .
docker build --target certificate-optimizer \
  -t "onekb-certificate-optimizer:$release_tag" -f server/Dockerfile .
```

Set the runtime tag through `ONEKB_IMAGE` or `start.sh`, the optimizer tag in `cache-certificates.sh`, and update the Unraid template. Install changed host scripts atomically under `bin/`, retaining backups. Validate against the active configuration, recreate the container and verify publicly before removing rollback resources. Replacement images need the required patches/modules and njs `js_preload_object` support (0.7.8+).

For image-only updates, create and inspect the candidate before stopping the current service. Under the certificate and optimizer locks, verify the exact original container settings, page/TLS release pointers, immutable file hashes and metadata, and complete cache inventory. Retain the previous image, container and startup/template files. Verify all four bodies, full certificate chains with normal trust, and compressed-certificate lengths before and after installing the intended image tag. A failure must restore and verify the original service while preserving independent input changes.

<details>
<summary>Past deployments and benchmarks</summary>

A December 2 deployment updated the origin to nginx 1.30.8 with its matching official Alpine njs module. See the [runtime verification](../measurements/deployment-20261202-nginx1308.json) for the rollback image and the before-and-after HTTP and certificate checks.

An earlier image on December 2 updated OpenSSL to 3.5.10 with nginx 1.30.7 and TLS patches. The [verified image-only deployment](../measurements/deployment-20261202-openssl3510.json) records the retained rollback image, exact page responses over HTTP/1.1, HTTP/2, and HTTP/3, and matching certificate chains and encodings.

The October 25 image from source `79fd19662243a6968bbf4e00ddfff1b336000d77` is `sha256:bd2a90f1661d741e5a2788ac19b6054116b5bca44103a8b6a8af6ab09ec127e3`. The [verified deployment](../measurements/deployment-20261025-adjacent.json) records the retained rollback container and current protocol checks. Its `libcrypto.so.3` differs from the earlier fixture library in 29 bytes within the build-date string and GNU build-id descriptor. Independent ELF comparison verified every other byte unchanged; raw library hashes differ. This recorded build-metadata difference is not a transport saving.

Earlier records cover the [October 23 transport deployment](../measurements/deployment-20261023-len.json) and the [October 25 DNS helper fix](../measurements/maintenance-20261025-dns-lock.json). A December 1 [loopback benchmark](../measurements/worker-cpu-20261201-native.json) measured 18.75 → 14.38 µs of worker CPU per request for the 376 B Brotli response.

</details>

The activation comparison preserves raw Docker inspections. For a container prepared with `docker create --cidfile`, it validates the exact expected stdout/stderr attachment flags and owned CID-file path before comparing effective settings. It also accepts only the observed `null` versus `false` representation of the enabled OOM killer. All other configuration, security, mount and port fields remain subject to the full comparison. These specific creation fields are recorded as raw differences, not described as byte-identical settings.

Use a bounded normal execution deadline and allow ownership-checked cleanup and rollback to finish after TERM. An outer kill timer can interrupt recovery. A timed-out Docker client does not prove that its daemon operation was canceled; inspect the exact service state before retrying.

## Certificates and DNS

Native nginx ACME renews ECDSA certificates using Let's Encrypt's `tlsserver` profile and ISRG Root X2 chain preference. The publisher checks trust, hostname, at least one day's validity and matching keys. Each poll verifies the complete served chains for all three hostnames. Renewals activate atomically and failed activations restore and verify the previous chains. When the ACME files match the active release, the publisher checks that release in place. An isolated benchmark measured 64 → 42 process launches and 117 → 87 ms of CPU per unchanged poll. [Measurements and replay](../measurements/certificate-publisher-20261201-local.json).

Optional compression tests a bounded distance-code pool, retaining the baseline recipe and smaller exact saved output. It receives public PEM files only, without network or private keys, with a 45-second deadline and five-second stop grace. Failure permits renewal with normal compression. The runtime accepts cached encodings only after complete decompression and exact comparison. Refreshing unchanged certificates' compression requires running the helper, testing and reloading nginx.

On December 11 the [optional cache update](../measurements/deployment-20261211-cache.json) installed the [saved public encoding](../compression/certificates/README.md#december-11-renewal) and its replay file under both locks. It left the [389 B release](../measurements/deployment-20261211-brotli.json) in place. The [page recheck](../measurements/deployment-20261211-page-recheck.json) retains the original activation log hash and release marker check. All seven active files, the running image and the public responses were checked again.

For certificate bodies up to 8 KiB, the renewal helper tries two ways to smooth the Brotli symbol counts and one quality-10 encoding after its usual distance search. All three share the existing five-second search budget. Across five site chains, fresh cache entries were 0–4 bytes smaller. The three hand-optimized December entries still win when present. [Measurements](../measurements/certificate-renewal-brotli-20261201-local.json) · [Replay tool](../tools/measure-certificate-renewal.py).

For zlib-only clients, renewal writes `<certificate-body-sha256>.zz` when one Zopfli iteration beats stock zlib. [December zlib measurements](../measurements/certificate-zlib-20261201-local.json).

At configuration load, the static certificate cache also tries Zstandard level 16 on certificate bodies up to 16 KiB. It installs a shorter stream only after decoding it to the same certificate. [December measurements](../measurements/certificate-zstd-20261201-local.json).

Standalone `python3 tools/optimize-certificates.py --build-encoder ENCODER.so` needs Python 3.12+ and a C compiler. Reusing `--encoder ENCODER.so` requires its generated `ENCODER.so.json`; `--archive` supplies pinned sources offline.

The five-minute DNS check reads all three records on one provider connection when their addresses match. [Measured polls](../measurements/dns-poll-20261201.json). DNS updates confirm IPv4 changes with a second lookup. Store the Cloudflare token at `secrets/cloudflare-dns-token`, root-owned mode 600 inside a mode-700 directory, outside the container. It needs Zone / DNS / Edit access and must work after an IP change. `--verify-write` submits the current address to check access.

The recorded five-minute Unraid schedules are `/boot/config/plugins/user.scripts/onekb-certificates.cron` and `onekb-dns.cron`; install them separately. Lock contention skips overlapping runs; other lock failures report an error and exit unsuccessfully.

## Recovery

Undo a page deployment using its paired `backups/nginx.conf-RELEASE_ID` and `backups/previous-RELEASE_ID`: both describe the state **before that deployment**. Under `state/certificates.lock`, restore configuration and the `site/current` symlink, then run `docker exec onekb-website nginx -t` and `docker exec onekb-website nginx -s reload`. Certificate releases are independent.

For that December 11 cache update, use the backup and digests in the [cache receipt](../measurements/deployment-20261211-cache.json). Under the certificate and optimizer locks, check that the input and pair still match. Restore only those two files with their original metadata, test and reload nginx and check the exact public compressed message on fresh connections. Stop if a renewal or independent edit changed the inputs.

For image rollback, recreate the container with `ONEKB_IMAGE=PREVIOUS_IMAGE` and compatible scripts, mounts and configuration. Retain rollback resources until live checks pass.
