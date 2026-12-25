# Hosting

This is the runbook for an existing nginx installation on Unraid and Docker. Cloudflare handles DNS only. **A GitHub push leaves the running server unchanged.**

| What changed? | Where to start |
| --- | --- |
| HTML, page encodings, `site.js` or `nginx.conf` | [Deploy a page](#deploy-a-page) |
| nginx, OpenSSL, modules or host scripts | [Build and deploy](#build-and-deploy) |
| Certificates, compressed encodings or DNS | [Certificates and DNS](#certificates-and-dns) |
| A release failed or a command timed out | [Recovery](#recovery) |
| You’re adapting this to another host | [Prepare an installation](#prepare-an-installation) |

## Deploy a page

Commit and push the finished website changes. Keep the checkout unchanged through public verification. From the repository root, substitute the configured SSH host or alias.

```sh
npm run deploy -- YOUR_SSH_HOST
npm run build
npm run verify:live -- --public-pages
npm run verify:alias -- --public-pages
```

1. **Upload.** [deploy.sh](deploy.sh) builds a private snapshot of the four page bodies, `representations.json`, `site.js` and `nginx.conf`. Under the certificate lock it compares all seven uploaded files against the local SHA-256 manifest before testing nginx.
2. **Activate.** After reload, the script checks the exact release marker on the private TLS listener. The ACME vhost needs a valid, trusted certificate. The script checks every body and encoding on each active serving path. If activation fails it rolls back and checks the previous release. A legacy configuration without a recognized marker cannot prove which worker generation is serving.
3. **Verify publicly.** The deploy leaves local `public/` untouched. The separate build refreshes it for the [public checks](../TRANSPORT.md#verification) against the main site and alias. To bypass the one-day browser cache manually, use a fresh query such as `?v=RELEASE_ID`.

Run `python3 tools/test_deployment.py` for offline deployment regressions. Page deployment leaves images, host scripts and the Unraid template alone.

The December 25 configuration needs the patched nginx image. Upgrade the image with the previous page active, then deploy the page. To roll back both, restore the previous page and configuration **before** starting the previous image. It cannot parse the new directives. Stop nginx gracefully with `QUIT` and confirm both counters persisted before switching containers.

## Recovery

**After a timeout**, inspect the actual service state before retrying. Docker may still be completing a request after the client exits. Bound the normal operation, then let ownership checks, cleanup and rollback finish after TERM. An outer kill timer can interrupt recovery.

### Page

Use the ID of the deployment you want to undo. The two backups for that ID describe the state **before** the deployment.

1. Under `state/certificates.lock`, restore `nginx/nginx.conf` from `backups/nginx.conf-RELEASE_ID` and the `site/current` symlink from `backups/previous-RELEASE_ID`. Leave the independent certificate release in place.
2. Run `docker exec onekb-website nginx -t`. Only if that passes, run `docker exec onekb-website nginx -s reload`.
3. Check the restored release marker and all four representations. Verify publicly against the restored version.

### Certificate cache

For the December 11 update, use the backup and digests in the [cache receipt](../measurements/deployment-20261211-cache.json). Hold the certificate and optimizer locks. **Stop if a renewal or independent edit changed the inputs or the installed pair.** Restore only those two files with their original metadata. Test and reload nginx, then check the exact compressed message on fresh public connections.

### Image

Recreate the container with `ONEKB_IMAGE=PREVIOUS_IMAGE` and compatible scripts, mounts and configuration. Check the original service against the saved inspection and release records. Preserve independent changes. Keep rollback resources until live verification passes.

## Build and deploy

The [Dockerfile](Dockerfile) pins nginx, OpenSSL and the required modules. Review the [protocol patches and tests](../TRANSPORT.md) before replacing the image. The runtime needs those patches and modules, including njs `js_preload_object` support (0.7.8+).

Build on the Docker host with fresh tags.

```sh
release_tag=YOUR_NEW_RELEASE_TAG
docker build -t "onekb-nginx:$release_tag" -f server/Dockerfile .
docker build --target certificate-optimizer \
  -t "onekb-certificate-optimizer:$release_tag" -f server/Dockerfile .
```

For an image-only change, keep the page, TLS releases and cache fixed.

1. Create and inspect the candidate **before stopping the running service**. Retain the previous image, container, startup script and template.
2. Under the certificate and optimizer locks, check the original container settings, page and TLS release pointers, immutable file hashes and metadata, and full cache inventory. Verify all four bodies, full chains with normal trust and compressed certificate lengths.
3. Set the runtime tag via `ONEKB_IMAGE` or `start.sh` and the optimizer tag in `cache-certificates.sh`. Update the Unraid template. If host scripts changed, back them up and install them atomically under `bin/`.
4. Validate against the active configuration, recreate the container and verify the intended image tag. Repeat the body, chain and compressed-length checks and verify publicly. On failure, [restore and verify the original service](#image).

<details>
<summary>Which Docker inspection differences are expected?</summary>

Keep both raw inspections. For `docker create --cidfile`, validate the exact stdout/stderr attachment flags and owned CID-file path before comparing effective settings. The enabled OOM killer can appear as `null` or `false`. Record those differences. Compare every other configuration, security, mount and port field in full.

</details>

## Certificates and DNS

Install the five-minute Unraid schedules separately. The recorded files are `/boot/config/plugins/user.scripts/onekb-certificates.cron` and `onekb-dns.cron` in the same directory. Contention skips an overlapping run. Other lock failures report an error and exit unsuccessfully.

### Renewal

Native nginx ACME renews ECDSA certificates using Let’s Encrypt’s `tlsserver` profile and ISRG Root X2 chain preference. The publisher checks trust, hostname, at least one day’s validity and matching keys. When the ACME files match the active release, it checks that release in place. Normal polls verify the complete served chains for all three hostnames. Renewal switches releases atomically. Failed activations restore and verify the previous chains.

After a restore, check that `tls/current` resolves to a complete release before relying on it for rollback. The saved fingerprint alone cannot establish that.

### Optional compression

The optimizer gets public PEM files only, without network access or private keys. It has a 45-second deadline and five seconds to stop. If it fails, renewal can proceed with normal compression. The runtime accepts a cached encoding only after full decompression and exact comparison.

To refresh an unchanged certificate’s encoding, run the cache helper, test and reload nginx, then verify the served message. For a [saved pair](../compression/certificates/README.md#december-11-renewal), preserve the previous files and metadata under both locks. See [cache recovery](#certificate-cache).

<details>
<summary>Encoder choices and offline build requirements</summary>

The Brotli search tries a bounded set of distance codes and retains the baseline recipe and any smaller exact saved output.

For certificate bodies up to 8 KiB, the renewal helper tries two ways to smooth the Brotli symbol counts and one quality-10 encoding after its usual distance search. All three share the existing five-second search budget. Across five site chains, fresh cache entries were 0–4 bytes smaller. The three hand-optimized December entries still win when present. [Measurements](../measurements/certificate-renewal-brotli-20261201-local.json) · [Replay tool](../tools/measure-certificate-renewal.py).

For zlib-only clients, renewal writes `<certificate-body-sha256>.zz` when one Zopfli iteration beats stock zlib. [December zlib measurements](../measurements/certificate-zlib-20261201-local.json).

At configuration load, the static certificate cache also tries Zstandard level 16 on certificate bodies up to 16 KiB. It installs a shorter stream only after decoding it to the same certificate. [December measurements](../measurements/certificate-zstd-20261201-local.json).

Standalone `python3 tools/optimize-certificates.py --build-encoder ENCODER.so` needs Python 3.12+ and a C compiler. Reusing `--encoder ENCODER.so` requires its generated `ENCODER.so.json`. Use `--archive` for pinned sources offline.

</details>

### DNS

Store the Cloudflare token outside the container at `secrets/cloudflare-dns-token`, root-owned mode 600 inside a mode-700 directory. It needs Zone / DNS / Edit access that still works after an IP change. **`--verify-write` submits the current address to Cloudflare.**

When the addresses match, one provider connection reads all three records. The updater confirms IPv4 changes with a second lookup. [Measured polls](../measurements/dns-poll-20261201.json).

## Prepare an installation

Start with a Linux/Docker host, an initial page release, nginx configuration and certificates.

- **Deploy client** — Node.js 22+, npm, `sh`, SSH/SCP and `shasum`. Public verification needs curl with HTTP/2.
- **Runtime image** — curl with CA trust for the private TLS listener.
- **Host** — curl, OpenSSL, `/etc/ssl/certs/ca-certificates.crt`, `flock`, `timeout` and GNU utilities (`mv -T`, `readlink -f`, `stat`, `sha256sum`). DNS updates also need Bash and jq.

| Setting | Files |
| --- | --- |
| Domains and redirects | [nginx.conf](nginx.conf), [site.js](site.js) |
| Paths, LAN address, ports, container/image names | [start.sh](start.sh), [deploy.sh](deploy.sh), [Unraid template](unraid-template.xml) |
| Certificate paths, hostnames, container/optimizer names | [publish-certificates.sh](publish-certificates.sh), [cache-certificates.sh](cache-certificates.sh) |
| Cloudflare zones and record IDs | [update-dns.sh](update-dns.sh) |
| Verification targets | [verify.mjs](verify.mjs), [verify-alias.mjs](verify-alias.mjs) |

Defaults are `/mnt/user/appdata/onekb-website`, LAN address `192.168.0.2` and container `onekb-website`. Deployment and certificate scripts hardcode the container name. Startup overrides alone do not update them.

Under the base directory, `nginx/nginx.conf` is active configuration. `site/releases/` and `tls/releases/` hold immutable releases with `current` symlinks. `acme/` holds renewal state, `tls/compressed/` optional certificate encodings, `bin/` host scripts, `state/` locks and `backups/` rollback records.

Forward public 80 to host TCP 8080 and 443 to TCP/UDP 8443. Keep listener 9443 internal and DNS unproxied. Site/configuration/TLS mounts are read-only. ACME state is writable. Unraid autostart is separate from Docker's `restart=unless-stopped`.

## Page views and hellos

The [view counter](../measurements/deployment-20261215-views.json) and [hello button](../measurements/deployment-20261215-hi.json) share one numeric njs dictionary. Keep the existing zone name and the keys `total` and `hi` across reloads. The existing private writable mount holds the state file at `/acme/page-views.json` (host `acme/page-views.json`). Keep that file with the volume during migrations. A clean stop saves both totals. An abrupt shutdown can lose increments since the last save.

In an isolated copy of the deployed image, the first navigation returned 1. After a weighted encoding request and 20 concurrent loads, the next view after reload was 23. Repeating the batch and restarting cleanly gave 45. HEAD, prefetch, missing destinations, images and 404s did not increment it.

The isolated hello test sent ten concurrent POSTs per batch. The first navigation after reload showed 23 views and 10 hellos. After a clean restart it showed 45 and 20. GETs and cross-origin POSTs to `/hi` left the totals alone. Use a disposable state directory for this test.

## Deployment records

The final December 25 [image switch](../measurements/deployment-20261225-frame-runtime.json) installed `onekb-nginx:20261225-frames` with the same page and certificate cache. The [page release](../measurements/deployment-20261225-frames.json) then changed only the Brotli file and its preload entry.

The December 25 [runtime and certificate checks](../measurements/deployment-20261225-transport.json) cover the switch to `onekb-nginx:20261225-timing`, both persistent totals and the new compressed messages. The [page deployment](../measurements/deployment-20261225-transfer.json) then enabled the [packet settings](../TRANSPORT.md#small-page-packet-tests) and served the 694 B body.

The [Algorithmic Garden release](../measurements/deployment-20261214-garden.json) added the fifth project on December 14. The server image stayed the same.

The [earlier December 14 project update](../measurements/deployment-20261214-projects.json) changed the page and its compressed files. The server image stayed the same. All 24 public page checks and four alias checks passed.

The December 11 [accessibility change](../measurements/deployment-20261211-reflow.json) updated the HTML. The [389 B release](../measurements/deployment-20261211-brotli.json) changed only the Brotli file and its preload entry. Both ran on the same image.

The [optional cache update](../measurements/deployment-20261211-cache.json) replaced the saved certificate encoding and replay file under both locks. The [page recheck](../measurements/deployment-20261211-page-recheck.json) preserves the activation log hash and release marker check and verifies all seven files, the image and public responses.

[Offline build and upload tests](../measurements/audit-20261211-local.json) showed that skipping duplicate Brotli settings cut the median build from 438 to 311 ms over 12 alternating pairs. Appending a byte to each upload in turn stopped all seven attempts before activation. The previous test accepted all seven because it used the upload itself as its reference.

An [isolated publisher benchmark](../measurements/certificate-publisher-20261201-local.json) measured 64 → 42 process launches and 117 → 87 ms of CPU per unchanged poll.

<details>
<summary>Earlier images, rollback records and benchmarks</summary>

A December 2 deployment updated the origin to nginx 1.30.8 with its matching official Alpine njs module. See the [runtime verification](../measurements/deployment-20261202-nginx1308.json) for the rollback image and the before-and-after HTTP and certificate checks.

An earlier image on December 2 updated OpenSSL to 3.5.10 with nginx 1.30.7 and TLS patches. The [verified image-only deployment](../measurements/deployment-20261202-openssl3510.json) records the retained rollback image, exact page responses over HTTP/1.1, HTTP/2, and HTTP/3, and matching certificate chains and encodings.

The October 25 image from source `79fd19662243a6968bbf4e00ddfff1b336000d77` is `sha256:bd2a90f1661d741e5a2788ac19b6054116b5bca44103a8b6a8af6ab09ec127e3`. The [verified deployment](../measurements/deployment-20261025-adjacent.json) records the retained rollback container and current protocol checks. Its `libcrypto.so.3` differs from the earlier fixture library in 29 bytes within the build-date string and GNU build-id descriptor. Independent ELF comparison verified every other byte unchanged. Raw library hashes differ. This recorded build-metadata difference is not a transport saving.

Earlier records cover the [October 23 transport deployment](../measurements/deployment-20261023-len.json) and the [October 25 DNS helper fix](../measurements/maintenance-20261025-dns-lock.json). A December 1 [loopback benchmark](../measurements/worker-cpu-20261201-native.json) measured 18.75 → 14.38 µs of worker CPU per request for the 376 B Brotli response.

</details>
