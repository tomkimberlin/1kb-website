# What the MIT license covers

Tom Kimberlin offers his original, reusable code in this repository under the [MIT License](LICENSE). This includes the HTML structure and CSS in [index.html](index.html), the site handler, and his original build, deployment, optimization, testing and measurement code.

If you use the page as a template, replace the personal text, name, contact details and branding with your own. The grant excludes those elements, images, benchmark data, certificates and other fixtures. It grants no rights to third-party content or code, including copied, vendored or modified upstream excerpts, or to material of uncertain origin. The same boundaries apply to generated copies.

## Third-party notices

The [Dockerfile](server/Dockerfile) downloads nginx and OpenSSL at build time. The optimizer scripts fetch encoder sources separately. This repository contains patches and excerpts. Keep the applicable upstream notices and terms with that material.

- **OpenSSL 3.5.10** — [Apache License 2.0](LICENSES/Apache-2.0.txt). In `server/`, `certificate-compression.patch`, `tls-flight.patch` and `ticket-nonce.patch` modify OpenSSL. The affected files carry these notices.

  > Copyright 1998-2026 The OpenSSL Project Authors. All Rights Reserved.<br>
  > Copyright 1995-2026 The OpenSSL Project Authors. All Rights Reserved.<br>
  > Copyright (c) 2002, Oracle and/or its affiliates. All rights reserved<br>
  > Copyright 2005 Nokia. All rights reserved.

- **nginx 1.30.8** — [nginx license and copyright notice](LICENSES/nginx.txt). The other patches in `server/` modify nginx or extend earlier patches to it. The affected files also credit Valentin V. Bartenev, Ruslan Ermilov and Roman Arutyunyan.
- **Google Brotli** — [Brotli Authors’ MIT notice](tools/brotli-391-20261028-LICENSE). This applies to upstream excerpts in the encoder tools and recipes, including `optimize-brotli.py`, `tools/optimize-certificates.py` and the [saved entropy patch](measurements/brotli-entropy-zero6-recipe.patch).
- **Zopfli** — [Apache License 2.0](LICENSES/Apache-2.0.txt). Copyright 2011 Google Inc. All Rights Reserved. The tuned mode in `optimize-gzip.py` changes a threshold in the downloaded `deflate.c`.

The build fetches headers-more separately. [nginx.conf](server/nginx.conf) loads it alongside the JavaScript and ACME modules. These modules, base images, libraries and other dependencies retain their own licenses.
