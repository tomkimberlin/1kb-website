FROM nginx@sha256:0e52bd054126cdc040b1276c0af347aeb02a41b9cfe305d6094767ac30e97949 AS build
RUN apk add --no-cache build-base perl linux-headers curl brotli-dev zlib-dev zstd-dev
WORKDIR /build
RUN curl -fLsS https://www.openssl.org/source/openssl-3.5.10.tar.gz -o openssl.tar.gz \
 && echo '809c73022dfbda5dc7c6c6908cb838d59cbbace61c02f4e6b5cbf0b3c456ca03  openssl.tar.gz' | sha256sum -c - \
 && tar xzf openssl.tar.gz
WORKDIR /build/openssl-3.5.10
COPY server/certificate-compression.patch /build/certificate-compression.patch
RUN patch --fuzz=0 -p1 < /build/certificate-compression.patch
COPY server/tls-flight.patch /build/tls-flight.patch
RUN patch --fuzz=0 -p1 < /build/tls-flight.patch
COPY server/ticket-nonce.patch /build/ticket-nonce.patch
RUN patch --fuzz=0 -p1 < /build/ticket-nonce.patch
RUN ./Configure --prefix=/opt/openssl --libdir=lib shared zlib enable-brotli enable-zstd no-tests \
 && make -j4 >/tmp/build.log 2>&1 && make install_sw >/tmp/install.log 2>&1
FROM build AS compression-test
COPY tools/verify-certificate-compression.c /build/verify-certificate-compression.c
RUN cc -Wall -Wextra -Werror -I/opt/openssl/include /build/verify-certificate-compression.c -L/opt/openssl/lib -Wl,-rpath,/opt/openssl/lib -lcrypto -lbrotlienc -lbrotlidec -o /build/verify-certificate-compression \
 && /build/verify-certificate-compression

COPY tools/verify-tls-flight.c /build/verify-tls-flight.c
RUN cc -O2 -Wall -Wextra -Werror -Wno-unused-parameter -DCOALESCE_INTERNAL -DRESUME_COALESCING -I/build/openssl-3.5.10 -I/build/openssl-3.5.10/include /build/verify-tls-flight.c /build/openssl-3.5.10/libssl.a /build/openssl-3.5.10/libcrypto.a -lbrotlienc -lbrotlidec -lbrotlicommon -lzstd -lz -ldl -pthread -o /build/verify-tls-flight \
 && /build/verify-tls-flight

COPY tools/verify-ticket-nonce.c /build/verify-ticket-nonce.c
RUN cc -O2 -Wall -Wextra -Werror -Wno-unused-parameter -I/build/openssl-3.5.10 -I/build/openssl-3.5.10/include /build/verify-ticket-nonce.c /build/openssl-3.5.10/libssl.a /build/openssl-3.5.10/libcrypto.a -lbrotlienc -lbrotlidec -lbrotlicommon -lzstd -lz -ldl -pthread -o /build/verify-ticket-nonce \
 && /build/verify-ticket-nonce

FROM nginx@sha256:0e52bd054126cdc040b1276c0af347aeb02a41b9cfe305d6094767ac30e97949 AS headers
RUN apk add --no-cache build-base curl pcre2-dev zlib-dev brotli-dev zstd-dev linux-headers
WORKDIR /build
RUN curl -fLsS https://nginx.org/download/nginx-1.30.8.tar.gz -o nginx.tar.gz \
 && echo 'f867314ada32e717b949930859656c48a72dc6657aec598db58af2f98a40e1c1  nginx.tar.gz' | sha256sum -c - \
 && curl -fLsS https://github.com/openresty/headers-more-nginx-module/archive/refs/tags/v0.40.tar.gz -o headers.tar.gz \
 && echo 'c14cb5e6c998590c209efbf77bd7637ce2cab02332e4192756a8af5b26ba4284  headers.tar.gz' | sha256sum -c - \
 && tar xzf nginx.tar.gz && tar xzf headers.tar.gz
COPY --from=compression-test /opt/openssl /opt/openssl
WORKDIR /build/nginx-1.30.8
COPY server/small-responses.patch /build/small-responses.patch
RUN patch --fuzz=0 -p1 < /build/small-responses.patch
COPY server/static-responses.patch /build/static-responses.patch
RUN patch --fuzz=0 -p1 < /build/static-responses.patch
COPY server/status-encoding.patch /build/status-encoding.patch
RUN patch --fuzz=0 -p1 < /build/status-encoding.patch
COPY server/http2-public-fields.patch /build/http2-public-fields.patch
RUN patch --fuzz=0 -p1 < /build/http2-public-fields.patch
COPY server/http2-memory-records.patch /build/http2-memory-records.patch
RUN patch --fuzz=0 -p1 < /build/http2-memory-records.patch
COPY server/http2-timing.patch /build/http2-timing.patch
RUN patch --fuzz=0 -p1 < /build/http2-timing.patch
COPY server/bodyless-request.patch /build/bodyless-request.patch
RUN patch --fuzz=0 -p1 < /build/bodyless-request.patch
COPY server/quic-defaults.patch /build/quic-defaults.patch
RUN patch --fuzz=0 -p1 < /build/quic-defaults.patch
COPY server/quic-backend-defaults.patch /build/quic-backend-defaults.patch
RUN patch --fuzz=0 -p1 < /build/quic-backend-defaults.patch
COPY server/quic-stream-offset.patch /build/quic-stream-offset.patch
RUN patch --fuzz=0 -p1 < /build/quic-stream-offset.patch
COPY server/quic-fin.patch /build/quic-fin.patch
RUN patch --fuzz=0 -p1 < /build/quic-fin.patch
COPY server/quic-packet-end-len.patch /build/quic-packet-end-len.patch
RUN patch --fuzz=0 -p1 < /build/quic-packet-end-len.patch
COPY server/quic-adjacent-stream.patch /build/quic-adjacent-stream.patch
RUN patch --fuzz=0 -p1 < /build/quic-adjacent-stream.patch
COPY server/quic-initial-probe.patch /build/quic-initial-probe.patch
RUN patch --fuzz=0 -p1 < /build/quic-initial-probe.patch
COPY server/quic-idle-credit.patch /build/quic-idle-credit.patch
RUN patch --fuzz=0 -p1 < /build/quic-idle-credit.patch
COPY server/certificate-cache.patch /build/certificate-cache.patch
RUN patch --fuzz=0 -p1 < /build/certificate-cache.patch
COPY server/zstd-certificate.patch /build/zstd-certificate.patch
RUN patch --fuzz=0 -p1 < /build/zstd-certificate.patch
COPY server/zlib-certificate-cache.patch /build/zlib-certificate-cache.patch
RUN patch --fuzz=0 -p1 < /build/zlib-certificate-cache.patch
COPY server/http2-batch-ticket.patch /build/http2-batch-ticket.patch
RUN patch --fuzz=0 -p1 < /build/http2-batch-ticket.patch
COPY server/quic-batch-reads.patch /build/quic-batch-reads.patch
RUN patch --fuzz=0 -p1 < /build/quic-batch-reads.patch
COPY server/quic-join-handshake.patch /build/quic-join-handshake.patch
RUN patch --fuzz=0 -p1 < /build/quic-join-handshake.patch
RUN ./configure --prefix=/etc/nginx --sbin-path=/usr/sbin/nginx --modules-path=/usr/lib/nginx/modules --conf-path=/etc/nginx/nginx.conf --error-log-path=/dev/stderr --http-log-path=/dev/stdout --pid-path=/tmp/nginx.pid --lock-path=/tmp/nginx.lock --http-client-body-temp-path=/var/cache/nginx/client_temp --http-proxy-temp-path=/var/cache/nginx/proxy_temp --http-fastcgi-temp-path=/var/cache/nginx/fastcgi_temp --http-uwsgi-temp-path=/var/cache/nginx/uwsgi_temp --http-scgi-temp-path=/var/cache/nginx/scgi_temp --with-cc-opt="-DNGX_SSL_CERT_BROTLI_CACHE=1 -I/opt/openssl/include -Os -fstack-clash-protection -Wformat -Werror=format-security -fno-plt" --with-ld-opt="-L/opt/openssl/lib -lbrotlidec -lzstd -Wl,--as-needed,-O1,--sort-common -Wl,-z,pack-relative-relocs" --with-compat --with-http_ssl_module --with-http_v2_module --with-http_v3_module --add-dynamic-module=/build/headers-more-nginx-module-0.40 >/tmp/configure.log \
 && make -j4 >/tmp/modules.log
FROM headers AS quic-transport-test
COPY tools/verify-quic-transport.c tools/quic-transport-test.mk /build/tests/
RUN make -f objs/Makefile -f /build/tests/quic-transport-test.mk verify-quic-transport QUIC_TEST_SOURCE=/build/tests/verify-quic-transport.c QUIC_TEST_OUTPUT=/build/verify-quic-transport QUIC_TEST_CPPFLAGS=-DQUIC_TEST_REQUIRE_NATIVE=1 QUIC_TEST_LDFLAGS=-Wl,--gc-sections \
 && for mode in API_FALLBACK BORINGSSL_GUARD AWSLC_GUARD; do \
      make -f objs/Makefile -f /build/tests/quic-transport-test.mk verify-quic-transport QUIC_TEST_SOURCE=/build/tests/verify-quic-transport.c QUIC_TEST_OUTPUT=/build/verify-quic-$mode QUIC_TEST_CPPFLAGS=-DQUIC_TEST_$mode=1 QUIC_TEST_LDFLAGS=-Wl,--gc-sections || exit 1; \
    done

FROM quic-transport-test AS quic-stream-test
COPY tools/verify-quic-stream-offset.c tools/quic-stream-offset-test.mk tools/extract-quic-stream-resend.sh /build/tests/
RUN make -f objs/Makefile -f /build/tests/quic-stream-offset-test.mk verify-quic-stream-offset QUIC_STREAM_TEST_SOURCE=/build/tests/verify-quic-stream-offset.c QUIC_STREAM_TEST_EXTRACTOR=/build/tests/extract-quic-stream-resend.sh QUIC_STREAM_TEST_OUTPUT=/build/verify-quic-stream-offset

FROM quic-stream-test AS quic-fin-test
COPY tools/verify-quic-fin.c tools/quic-fin-test.mk tools/extract-quic-fin-fixtures.sh /build/tests/
RUN make -f objs/Makefile -f /build/tests/quic-fin-test.mk verify-quic-fin QUIC_FIN_TEST_SOURCE=/build/tests/verify-quic-fin.c QUIC_FIN_TEST_EXTRACTOR=/build/tests/extract-quic-fin-fixtures.sh QUIC_FIN_TEST_OUTPUT=/build/verify-quic-fin
COPY tools/verify-quic-handshake.c /build/tests/
RUN make -f objs/Makefile -f /build/tests/quic-fin-test.mk verify-quic-fin QUIC_FIN_TEST_SOURCE=/build/tests/verify-quic-handshake.c QUIC_FIN_TEST_EXTRACTOR=/build/tests/extract-quic-fin-fixtures.sh QUIC_FIN_TEST_OUTPUT=/build/verify-quic-handshake

FROM compression-test AS certificate-cache-test
COPY --from=headers /build/nginx-1.30.8/src/http/modules/ngx_http_ssl_brotli_cache.h /build/
COPY tools/verify-certificate-cache.c /build/verify-certificate-cache.c
COPY tools/fixtures/certificate-cache.pem tools/fixtures/certificate-cache.br tools/fixtures/certificate-cache.zz /build/fixtures/
RUN cc -O2 -Wall -Wextra -Werror -Wno-unused-parameter -I/build -I/build/openssl-3.5.10 -I/build/openssl-3.5.10/include /build/verify-certificate-cache.c /build/openssl-3.5.10/libssl.a /build/openssl-3.5.10/libcrypto.a -lbrotlienc -lbrotlidec -lbrotlicommon -lzstd -lz -ldl -pthread -o /build/verify-certificate-cache \
 && mkdir /tmp/cache-check && cd /tmp/cache-check \
 && /build/verify-certificate-cache /build/fixtures/certificate-cache.pem /build/fixtures/certificate-cache.br /build/fixtures/certificate-cache.zz

# Depend on both the FIN/transport/TLS branch and the completed cache gate.
FROM quic-fin-test AS quic-packet-end-len-test
COPY --from=certificate-cache-test /build/verify-certificate-cache /build/tests/prior-certificate-cache-gate
COPY tools/verify-quic-packet-end-len.c tools/quic-packet-end-len-test.mk tools/extract-quic-packet-end-len.sh /build/tests/
RUN make -f objs/Makefile -f /build/tests/quic-packet-end-len-test.mk verify-quic-packet-end-len QUIC_PACKET_TEST_SOURCE=/build/tests/verify-quic-packet-end-len.c QUIC_PACKET_TEST_EXTRACTOR=/build/tests/extract-quic-packet-end-len.sh QUIC_PACKET_TEST_OUTPUT=/build/verify-quic-packet-end-len QUIC_PACKET_TEST_LDFLAGS='-Wl,--gc-sections,--as-needed,-O1,--sort-common,-z,pack-relative-relocs'

# Keep the historical FIN/LEN targets, then verify fresh adjacent writes.
FROM quic-packet-end-len-test AS quic-adjacent-test
COPY tools/verify-quic-adjacent.c tools/quic-adjacent-test.mk tools/extract-quic-adjacent-fixtures.sh /build/tests/
RUN make -f objs/Makefile -f /build/tests/quic-adjacent-test.mk verify-quic-adjacent QUIC_ADJACENT_TEST_SOURCE=/build/tests/verify-quic-adjacent.c QUIC_ADJACENT_TEST_EXTRACTOR=/build/tests/extract-quic-adjacent-fixtures.sh QUIC_ADJACENT_FIN_EXTRACTOR=/build/tests/extract-quic-fin-fixtures.sh QUIC_ADJACENT_SCAFFOLD=/build/tests/verify-quic-fin.c QUIC_ADJACENT_TEST_OUTPUT=/build/verify-quic-adjacent

FROM nginx@sha256:0e52bd054126cdc040b1276c0af347aeb02a41b9cfe305d6094767ac30e97949 AS certificate-encoder
RUN apk add --no-cache build-base python3
COPY tools/optimize-certificates.py /opt/optimize-certificates.py
RUN python3 /opt/optimize-certificates.py --build-encoder /opt/onekb-encoder.so

FROM nginx@sha256:0e52bd054126cdc040b1276c0af347aeb02a41b9cfe305d6094767ac30e97949 AS certificate-optimizer
RUN apk add --no-cache python3 py3-zopfli=0.4.1-r1 zopfli=1.0.3_git20260213-r0
COPY --from=certificate-encoder /opt/onekb-encoder.so /opt/onekb-encoder.so
COPY --from=certificate-encoder /opt/onekb-encoder.so.json /opt/onekb-encoder.so.json
COPY tools/optimize-certificates.py /opt/optimize-certificates.py
ENTRYPOINT ["python3","/opt/optimize-certificates.py","--encoder","/opt/onekb-encoder.so","--zlib-cache"]

FROM nginx@sha256:8eb04fe3b385090e9aa02961f77398ad09b6bf33ab07f6669a5bb7acce22c0d3
RUN apk add --no-cache brotli-libs zlib zstd-libs
COPY --from=certificate-cache-test /opt/openssl/lib/libssl.so.3 /opt/openssl/lib/libcrypto.so.3 /opt/openssl/lib/
COPY --from=certificate-cache-test /opt/openssl/bin/openssl /opt/openssl/bin/openssl
ENV LD_LIBRARY_PATH=/opt/openssl/lib
COPY --from=quic-adjacent-test /build/nginx-1.30.8/objs/ngx_http_headers_more_filter_module.so /usr/lib/nginx/modules/

COPY --from=quic-adjacent-test /build/nginx-1.30.8/objs/nginx /usr/sbin/nginx
