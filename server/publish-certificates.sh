#!/bin/sh
# Run on the Docker host. Native nginx ACME renews; this publishes complete, validated
# certificate/key pairs and reloads nginx only when a certificate changes.
set -eu
umask 077
base=/mnt/user/appdata/onekb-website
mkdir -p "$base/tls/releases" "$base/state"
exec 9>"$base/state/certificates.lock"
if flock -n 9; then
    :
else
    lock_status=$?
    if test "$lock_status" = 1; then exit 0; fi
    printf 'Certificate publication lock failed (exit %s).\n' "$lock_status" >&2
    exit "$lock_status"
fi
snapshot=
next=
rollback_link=
state_next=
state_previous=
verification=
activation_started=false
reload_requested=false
committed=false
previous=
rollback() {
    rollback_ok=true
    rollback_pointer_ok=true
    if test -n "$previous"; then
        if ln -s "$previous" "$rollback_link"; then
            mv -Tf "$rollback_link" "$base/tls/current" || rollback_pointer_ok=false
        else
            rollback_pointer_ok=false
        fi
    else
        rm -f "$base/tls/current" || rollback_pointer_ok=false
    fi
    if test -f "$state_previous"; then
        mv "$state_previous" "$base/state/certificate-fingerprint" || rollback_ok=false
    else
        rm -f "$base/state/certificate-fingerprint" || rollback_ok=false
    fi
    if ! "$rollback_pointer_ok"; then return 1; fi
    if "$reload_requested"; then
        if test -z "$previous"; then
            printf 'No previous certificate release exists; live recovery cannot be verified.\n' >&2
            return 1
        fi
        docker exec onekb-website nginx -s reload || return 1
        case "$previous" in /*) rollback_expected=$previous;; *) rollback_expected=$base/tls/$previous;; esac
        verify_certificates "$rollback_expected" || return 1
    fi
    "$rollback_ok"
}
cleanup() {
    status=$?
    trap - EXIT
    trap '' HUP INT TERM
    if "$activation_started" && ! "$committed"; then
        if ! rollback; then printf 'Certificate rollback failed; inspect the previous release.\n' >&2; status=1; fi
    fi
    if test -n "$snapshot"; then rm -rf "$snapshot"; fi
    if test -n "$verification"; then rm -rf "$verification"; fi
    if test -n "$next"; then rm -f "$next" "$rollback_link" "$state_next" "$state_previous"; fi
    exit "$status"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
# A successful reload command only sends a signal. Check fresh, verified TLS
# connections before recording that nginx serves this complete certificate set.
verify_certificates() {
    expected=$1
    if test -z "$verification"; then
        verification=$(mktemp -d "$base/state/.certificate-check.XXXXXX") || return 1
    fi
    for attempt in 1 2 3; do
        verified=true
        for domain in tomkimberlin.com www.tomkimberlin.com tom.kimberlin.net; do
            # Stream session diagnostics through the PEM filter. This private
            # marker preserves the TLS exit status across the POSIX pipeline.
            rm -f "$verification/trusted" || return 1
            if ! {
                timeout -k 1 4 openssl s_client -connect 192.168.0.2:8443 \
                    -servername "$domain" -verify_hostname "$domain" \
                    -verify_return_error -CAfile /etc/ssl/certs/ca-certificates.crt \
                    -showcerts </dev/null 2>/dev/null && : >"$verification/trusted"
            } | awk '
                /^-----BEGIN CERTIFICATE-----$/ {
                    if (inside) { invalid=1; exit 1 }
                    # The ACME bundle separates adjacent PEM blocks with a blank line.
                    if (count) print ""
                    inside=1; count++
                }
                inside { print }
                /^-----END CERTIFICATE-----$/ {
                    if (!inside) { invalid=1; exit 1 }
                    inside=0
                }
                END { if (invalid || inside || !count) exit 1 }
            ' >"$verification/peer.pem" || ! test -f "$verification/trusted"; then
                verified=false
                break
            fi
            if cmp -s "$verification/peer.pem" "$expected/$domain.crt"; then continue; fi
            # ACME may serialize the very same chain with different PEM
            # whitespace. Compare the complete ordered DER in that case.
            if ! openssl crl2pkcs7 -nocrl -certfile "$expected/$domain.crt" -outform DER \
                -out "$verification/expected.der" >/dev/null 2>&1 || \
                ! openssl crl2pkcs7 -nocrl -certfile "$verification/peer.pem" -outform DER \
                -out "$verification/peer.der" >/dev/null 2>&1 || \
                ! cmp -s "$verification/peer.der" "$verification/expected.der"; then
                verified=false
                break
            fi
        done
        if "$verified"; then return 0; fi
        if test "$attempt" != 3; then sleep 1; fi
    done
    return 1
}
validate_pairs() {
    for domain in tomkimberlin.com www.tomkimberlin.com tom.kimberlin.net; do
        cert="$1/$domain.crt"
        # The trust and hostname checks use the same verified leaf.
        openssl verify -CAfile /etc/ssl/certs/ca-certificates.crt -verify_hostname "$domain" \
            -untrusted "$cert" "$cert" >/dev/null || return 1
        openssl x509 -in "$cert" -noout -checkend 86400 >/dev/null || return 1
        # Both commands serialize the SubjectPublicKeyInfo in canonical PEM.
        cert_pub=$(openssl x509 -in "$cert" -pubkey -noout) || return 1
        key_pub=$(openssl pkey -in "$1/$domain.key" -pubout) || return 1
        test -n "$cert_pub" && test "$cert_pub" = "$key_pub" || return 1
    done
}
matches_acme() {
    dir=$1
    for domain in tomkimberlin.com www.tomkimberlin.com tom.kimberlin.net; do
        set -- "$base/acme/$domain-"*.crt
        test "$#" -eq 1 && cmp -s "$1" "$dir/$domain.crt" \
            && cmp -s "${1%.crt}.key" "$dir/$domain.key" || return 1
    done
}
release_fingerprint() {
    sum=$(cat "$1/tomkimberlin.com.crt" "$1/www.tomkimberlin.com.crt" "$1/tom.kimberlin.net.crt" | sha256sum) || return 1
    printf '%s\n' "${sum%% *}"
}

live_drift=false
recorded=
if test -f "$base/state/certificate-fingerprint"; then recorded=$(cat "$base/state/certificate-fingerprint"); fi
release_root=$(cd "$base/tls/releases" && pwd -P)
active=$(readlink -f "$base/tls/current") || active=
case "$active" in
    "$release_root"/*)
        if test -n "$recorded" && matches_acme "$active"; then
            observed=$(release_fingerprint "$active")
            if test "$observed" = "$recorded"; then
                # Release files are immutable. Renewal during these comparisons
                # can leave work for the next poll, but cannot modify this input.
                validate_pairs "$active"
                if test "${ONEKB_PREPARE_ONLY:-0}" = 1 || verify_certificates "$active"; then exit 0; fi
                live_drift=true
            fi
        fi
        ;;
esac

snapshot=$(mktemp -d "$base/tls/releases/.pending.XXXXXX")
run=${snapshot##*/}
next="$base/tls/next-$run"
rollback_link="$base/tls/rollback-$run"
state_next="$base/state/certificate-fingerprint-$run"
state_previous="$base/state/certificate-fingerprint-previous-$run"
for domain in tomkimberlin.com www.tomkimberlin.com tom.kimberlin.net; do
    set -- "$base/acme/$domain-"*.crt
    test "$#" -eq 1
    # ACME does not take this host lock. Validate only the private snapshot:
    # renewal during copying either yields a complete pair or fails validation.
    cp "$1" "$snapshot/$domain.crt"
    cp "${1%.crt}.key" "$snapshot/$domain.key"
    chmod 600 "$snapshot/$domain.crt" "$snapshot/$domain.key"
done
validate_pairs "$snapshot"
fingerprint=$(release_fingerprint "$snapshot")
if ! "$live_drift" && test "$fingerprint" = "$recorded"; then
    if test "${ONEKB_PREPARE_ONLY:-0}" = 1 || verify_certificates "$snapshot"; then exit 0; fi
fi
# A unique immutable directory also avoids rewriting an older active release.
release="$base/tls/releases/$fingerprint-$run"
mv "$snapshot" "$release"
snapshot=
# Compression is optional: renewal must succeed even if its optimizer is absent.
if ! timeout -k 5 45 "$base/bin/cache-certificates.sh" "$release"; then
    printf 'Using normal certificate compression where no valid cache exists.\n' >&2
fi
previous=$(readlink "$base/tls/current" || true)
if test -f "$base/state/certificate-fingerprint"; then
    cp "$base/state/certificate-fingerprint" "$state_previous"
fi
ln -s "releases/${release##*/}" "$next"
activation_started=true
mv -Tf "$next" "$base/tls/current"
if test "${ONEKB_PREPARE_ONLY:-0}" != 1; then
    docker exec onekb-website nginx -t
    reload_requested=true
    docker exec onekb-website nginx -s reload
    if ! verify_certificates "$release"; then
        printf 'Published website certificate verification failed.\n' >&2
        exit 1
    fi
fi
printf '%s\n' "$fingerprint" > "$state_next"
mv "$state_next" "$base/state/certificate-fingerprint"
committed=true
printf 'Published validated website certificates.\n'
