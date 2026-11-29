#!/usr/bin/env bash
# HOMEPAD_API_UPSTREAM in the web image (SPEC-demo-mode §6.8, AC-024).
#
# docker-entrypoint.d/40-homepad-api-upstream.sh runs before nginx starts. Unset
# or blank, it writes nothing, so the image serves no /api. Set to
# http://host[:port], it writes the compose.yaml `location /api/` block pointing
# there. Anything else stops the container. This runs the script against each
# kind of value and checks what it wrote and how it exited. It also checks the
# block against compose.yaml's, so the two can't drift apart.
#
#   bash scripts/ci/api-upstream.test.sh
set -euo pipefail

repo="$(cd "$(dirname "$0")/../.." && pwd)"
script="$repo/docker-entrypoint.d/40-homepad-api-upstream.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

pass=0 fail=0 n=0
check() { # check <name> <command...>
  local name=$1; shift
  if "$@"; then pass=$((pass + 1)); echo "ok   - $name"
  else fail=$((fail + 1)); echo "FAIL - $name"; fi
}

# run <value|-unset->: runs the script with HOMEPAD_API_UPSTREAM set to <value>
# (or unset) and an empty snippet directory. Leaves $dir, $code, $out and $err.
# With leftover=1, the directory starts with an old api-proxy.conf and the
# security-headers.conf the image ships, as after an earlier run with it set.
run() {
  n=$((n + 1))
  dir="$work/snippets-$n"
  mkdir -p "$dir"
  if [ "${leftover:-}" = 1 ]; then
    echo 'location ^~ /api/ { proxy_pass http://old-api:8080; }' >"$dir/api-proxy.conf"
    echo '# headers' >"$dir/security-headers.conf"
  fi
  code=0
  if [ "$1" = "-unset-" ]; then
    env -u HOMEPAD_API_UPSTREAM HOMEPAD_API_PROXY_DIR="$dir" \
      sh "$script" >"$work/out" 2>"$work/err" || code=$?
  else
    env HOMEPAD_API_UPSTREAM="$1" HOMEPAD_API_PROXY_DIR="$dir" \
      sh "$script" >"$work/out" 2>"$work/err" || code=$?
  fi
  out=$(cat "$work/out") err=$(cat "$work/err")
}
exited() { [ "$code" -eq "$1" ]; }
wrote_nothing() { [ -z "$(ls -A "$dir")" ]; }
wrote_only_snippet() { [ "$(ls -A "$dir")" = "api-proxy.conf" ]; }
snippet_has() { grep -qxF -- "$1" "$dir/api-proxy.conf" 2>/dev/null; }
said_err() { printf '%s\n' "$err" | grep -qF -- "$1"; }

check "the script exists and is executable" test -x "$script"

# --- unset or blank: nothing changes ----------------------------------------
for v in -unset- "" " " "	"; do
  run "$v"
  label="unset"; [ "$v" = "-unset-" ] || label="blank ('$v')"
  check "$label exits 0" exited 0
  check "$label writes no snippet" wrote_nothing
  check "$label prints no error" test -z "$err"
done

# A snippet left from an earlier run (a kept writable layer, or a volume on
# the snippets directory) must not keep proxying once the setting is removed.
for v in -unset- "" " "; do
  leftover=1 run "$v"
  label="unset"; [ "$v" = "-unset-" ] || label="blank ('$v')"
  check "$label with a leftover snippet exits 0" exited 0
  check "$label removes the leftover api-proxy.conf" test ! -e "$dir/api-proxy.conf"
  check "$label leaves the other snippets alone" test -s "$dir/security-headers.conf"
done

# --- good values: the compose /api/ block, pointing there -------------------
# The block compose.yaml's web service uses, with `$$` unescaped, comments and
# indentation dropped. Only the proxy_pass target differs. Both use
# `location ^~ /api/`: each config has a regex location for static assets
# (`~* \.(?:js|css|png|…)$`), and nginx picks a matching regex over a plain
# prefix location, so /api/…/icon.png would be served from disk.
directives() { sed -e 's/#.*//' -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' | grep -v '^$'; }
compose_block=$(awk '/location \^~ \/api\/ \{/{on=1} on{print} on&&/^[[:space:]]*}[[:space:]]*$/{exit}' "$repo/compose.yaml" \
  | sed 's/\$\$/$/g' | directives || true)
check "compose.yaml has a location ^~ /api/ block to match" \
  bash -c '[ "$(printf "%s\n" "$1" | grep -c proxy_pass)" -eq 1 ]' _ "$compose_block"

for v in http://127.0.0.1:8080 http://api:8080 http://api http://homepad-api.example:65535 http://a:1 \
  http://homepad_api:8080 http://web_api_1 http://0.0.0.0:80 http://255.255.255.255 http://1a.2.3.4; do
  run "$v"
  check "$v exits 0" exited 0
  check "$v writes only api-proxy.conf" wrote_only_snippet
  check "$v prints no error" test -z "$err"
  check "$v proxies to itself" snippet_has "  proxy_pass $v;"
  check "$v says where /api goes" bash -c 'printf "%s\n" "$1" | grep -qF "/api/ goes to $2"' _ "$out" "$v"
  want=$(printf '%s\n' "$compose_block" \
    | sed "s#^proxy_pass .*#proxy_pass $v;#")
  got=$( { directives <"$dir/api-proxy.conf"; } 2>/dev/null || true)
  check "$v writes the same block as compose.yaml" [ "$got" = "$want" ]
done

# Spot-check the block line by line, so a broken compose.yaml can't hide a
# broken snippet.
run http://127.0.0.1:8080
for line in 'location ^~ /api/ {' '  client_max_body_size 16m;' '  proxy_http_version 1.1;' \
  '  proxy_set_header Host $host;' '  proxy_set_header X-Real-IP $remote_addr;' \
  '  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;' \
  '  proxy_set_header X-Forwarded-Proto $scheme;' '  proxy_set_header X-Forwarded-Host $host;' '}'; do
  check "the snippet has: $line" snippet_has "$line"
done
check "the snippet adds no header of its own (it keeps the server's security headers)" \
  bash -c '! grep -q add_header "$1" 2>/dev/null && test -f "$1"' _ "$dir/api-proxy.conf"

# --- anything else stops the container ---------------------------------------
nl=$'\n'
junk=(
  "https://api:8080" "HTTP://api:8080" "api:8080" "//api:8080" "ftp://api"
  "http://api:8080/" "http://api:8080/api" "http://api/x"
  "http://user:pass@api:8080" "http://user@api"
  "http://api:8080?x=1" "http://api#x"
  " http://api:8080" "http://api:8080 " "http://api :8080" "http://a pi"
  "http://api;" "http://api:8080; return 200" "http://api}" "http://\$host"
  "http://api:8080${nl}location / {" "${nl}http://api:8080" "http://api:8080${nl}"
  "http://" "http://:8080" "http://api:" "http://api:0" "http://api:65536"
  "http://api:080" "http://api:80a" "http://api:8080:9090"
  "http://[::1]:8080" "http://-api" "http://api-" "http://.api" "http://api." "http://a..pi"
  "http://999.1.1.1" "http://192.0.2.300:8080" "http://1.2.3" "http://1.2.3.4.5" "http://1"
  "http://01.2.3.4" "http://1.2.3.256" "http://1.2.3." "http://_" "http://api_" "http://_api"
)
for v in "${junk[@]}"; do
  run "$v"
  shown=$(printf '%q' "$v")
  check "$shown exits 1" exited 1
  check "$shown writes no snippet" wrote_nothing
  check "$shown says why" said_err "is not http://host:port"
done
run "https://api:8080"
check "the error names the value" \
  [ "$err" = "HOMEPAD_API_UPSTREAM=https://api:8080 is not http://host:port" ]

echo "# $pass passed, $fail failed"
[ "$fail" -eq 0 ]
