# --- build ---
FROM node:22.24-alpine AS build
WORKDIR /src
# Lockfile-exact install only. The old `|| npm install` fallback silently
# re-resolved dependencies when the lockfile was missing/stale — a supply-chain
# hole (unpinned versions in a prod image) and a repeatability hole. If npm ci
# fails, the build SHOULD fail.
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# #157: the build context has no .git, so vite.config.ts's `git rev-parse` always
# fell back to 'dev' and prod footers showed "homepad vN (dev)". CI knows the
# commit sha and passes it as --build-arg GIT_SHA=<short-sha>; promote it to an
# ENV so `vite build` reads process.env.GIT_SHA and bakes the real 7-char sha
# into __GIT_SHA__. Defaults to 'dev' for a context-only `docker build` with no arg.
ARG GIT_SHA=dev
ENV GIT_SHA=${GIT_SHA}
RUN npm run build

# --- runtime ---
FROM nginx:1.27-alpine
# Per-commit cache-bust for the runtime stage (#73). ci-shared passes
# --build-arg GIT_SHA=<commit sha>; a Docker ARG only invalidates the cache from
# its FIRST USE onward, so we reference it in a RUN *before* the COPYs below.
# Without this, the release build resolved this whole `FROM nginx` stage from a
# stale BuildKit/daemon cache: the corrected nginx.conf never re-COPYed and the
# `types { }` guard never re-ran, so staging kept reshipping the pre-fix conf
# under each new tag (manifest served application/octet-stream; Last-Modified
# frozen at 20:04:40 UTC across releases). Busting here forces both the dist
# COPY (advancing Last-Modified) and the nginx.conf COPY + guard to rebuild.
ARG GIT_SHA=dev
RUN echo "homepad build ${GIT_SHA}" > /etc/homepad-build-sha
COPY --from=build /src/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY nginx-security-headers.conf /etc/nginx/snippets/security-headers.conf
# HOMEPAD_API_UPSTREAM (SPEC-demo-mode §6.8): the nginx entrypoint runs this
# before nginx starts. Set, it writes snippets/api-proxy.conf, which nginx.conf
# includes by wildcard. Unset, it writes nothing and there is no /api.
COPY docker-entrypoint.d/40-homepad-api-upstream.sh /docker-entrypoint.d/
RUN chmod 755 /docker-entrypoint.d/40-homepad-api-upstream.sh
# Fail the build if the webmanifest MIME fix (#18/#69/#71) is missing from the
# conf that actually landed in the image, and reject an invalid config outright.
# On staging a stale `COPY nginx.conf` cache layer shipped the pre-fix conf
# despite fresh dist, so /manifest.webmanifest served application/octet-stream
# and PWA install stayed blocked. The `types { }` block is the directive that
# actually clears nginx's inherited mime map — it is what fixes the MIME type.
# We must assert on it: the pre-fix PR #23 conf (823bbd9) already contains the
# string `application/manifest+json` (as a bare default_type, no `types { }`),
# so grepping only for that string lets the cached pre-fix layer pass the guard
# (#71). Requiring `types { }` makes the cached pre-fix conf fail the build,
# forcing Docker to re-COPY the real conf. `nginx -t` additionally catches any
# config syntax error.
# version.json guard (release awareness): the built dist MUST contain the
# version probe the UI polls, and the conf MUST serve it no-store — otherwise
# deployed tabs can never learn a release shipped.
#
# Security-hardening guard (#414): the SAME stale-COPY failure mode re-shipped
# the *pre-hardening* conf under a fresh tag — the deployed image served no
# security headers, no `server_tokens off`, and version.json without no-store,
# because the grep guard above passed on the old conf (it predates `types { }`
# only for the manifest, not these directives). We now also assert each hardening
# invariant against the conf that actually landed:
#   - the security-headers snippet is present AND non-empty AND carries `nosniff`
#     (an EMPTY snippet is a real failure mode — `include` of an empty file is
#     valid to nginx, so `add_header` silently vanishes and `nginx -t` still
#     passes; only `test -s` + grep catch it);
#   - `server_tokens off` and the version.json `no-store` are in the conf.
#   - the snippet refuses framing: X-Frame-Options DENY and CSP
#     frame-ancestors 'none' (SPEC-iframe-sandbox-optin AC-006).
#   - the snippet's CSP is the full policy, not just frame-ancestors
#     (SPEC-cleanup-18.6.0 AC-006, #529): it must carry default-src 'self'.
# The pre-hardening conf lacks all three, so a stale/wrong conf now fails the
# build loudly instead of silently reshipping. Verified with a real nginx 1.27.5
# (matching this base image) that the shipped conf serves all four headers and
# no-store, and that an empty snippet drops them — a grep on strings is not
# enough, but these strings are the ones the pre-hardening conf provably lacks.
#
# HOMEPAD_API_UPSTREAM guard: write the script's /api/ block and run `nginx -t`,
# so a bad block fails the build, not a deploy. Then remove it, so the image
# ships the unset config, and run `nginx -t` on that (the config as shipped).
RUN grep -q 'types { }' /etc/nginx/conf.d/default.conf \
    && grep -q 'application/manifest+json' /etc/nginx/conf.d/default.conf \
    && grep -q 'location = /version.json' /etc/nginx/conf.d/default.conf \
    && grep -q 'server_tokens off' /etc/nginx/conf.d/default.conf \
    && grep -q 'no-store' /etc/nginx/conf.d/default.conf \
    && test -s /etc/nginx/snippets/security-headers.conf \
    && grep -q nosniff /etc/nginx/snippets/security-headers.conf \
    && grep -q 'X-Frame-Options "DENY"' /etc/nginx/snippets/security-headers.conf \
    && grep -q "frame-ancestors 'none'" /etc/nginx/snippets/security-headers.conf \
    && grep -q "default-src 'self'" /etc/nginx/snippets/security-headers.conf \
    && test -s /usr/share/nginx/html/version.json \
    && grep -qF 'include /etc/nginx/snippets/api-proxy*.conf;' /etc/nginx/conf.d/default.conf \
    && HOMEPAD_API_UPSTREAM=http://127.0.0.1:8080 /docker-entrypoint.d/40-homepad-api-upstream.sh \
    && grep -qF 'proxy_pass http://127.0.0.1:8080;' /etc/nginx/snippets/api-proxy.conf \
    && nginx -t \
    && rm /etc/nginx/snippets/api-proxy.conf \
    && nginx -t
EXPOSE 80
