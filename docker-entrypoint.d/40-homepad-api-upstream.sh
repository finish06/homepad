#!/bin/sh
# HOMEPAD_API_UPSTREAM: let the web container proxy /api itself
# (SPEC-demo-mode §6.8). The nginx image's entrypoint runs this before nginx
# starts.
#
# - Unset or blank: write nothing, and remove an old snippet. nginx.conf's
#   wildcard include finds no file, so the config has no /api location, as
#   before. Compose and Kubernetes route /api themselves and leave it unset.
# - http://<host>[:<port>] (a host name or IPv4 address, no path, no
#   credentials): write the same `location /api/` block compose.yaml uses,
#   pointing there. For one host, or a platform like Cloud Run with no ingress.
# - Anything else: say so and exit 1, which stops the container.
#
# Plain sh: the image's shell is busybox. Tested by
# scripts/ci/api-upstream.test.sh. HOMEPAD_API_PROXY_DIR moves the output, for
# that test.
set -eu

me=${0##*/}
dir=${HOMEPAD_API_PROXY_DIR:-/etc/nginx/snippets}
value=${HOMEPAD_API_UPSTREAM-}

# Blank means empty or only spaces, tabs and newlines. Remove a snippet left
# from an earlier run (a kept writable layer or a volume), so it can't keep
# proxying once the setting is gone.
if [ -z "$(printf "%s" "$value" | tr -d " \t\r\n")" ]; then
  rm -f "$dir/api-proxy.conf"
  exit 0
fi

bad() {
  printf "%s\n" "HOMEPAD_API_UPSTREAM=$value is not http://host:port" >&2
  exit 1
}

rest=${value#http://}
[ "$rest" != "$value" ] || bad
case "$rest" in
  *:*) host=${rest%%:*} port=${rest#*:} ;;
  *) host=$rest port=none ;;
esac

# Host: dot-separated labels of letters, digits, hyphens and underscores
# (Docker names such as homepad_api). A label can't be empty or start or end
# with a hyphen or underscore. This also rules out paths, credentials, queries,
# spaces, `;`, `$`, braces, brackets and newlines.
[ -n "$host" ] || bad
case "$host" in
  *[!A-Za-z0-9_.-]* | .* | *. | *..* | [-_]* | *[-_] | *.[-_]* | *[-_].*) bad ;;
esac
# Only digits and dots: it must be an IPv4 address, four numbers from 0 to 255
# with no leading zero.
case "$host" in
  *[!0-9.]*) ;;
  *)
    rest4=$host.
    for _ in 1 2 3 4; do
      octet=${rest4%%.*} rest4=${rest4#*.}
      case "$octet" in
        '' | 0?* | ????*) bad ;;
      esac
      [ "$octet" -le 255 ] || bad
    done
    [ -z "$rest4" ] || bad
    ;;
esac
# Port: 1 to 65535, digits only, no leading zero.
if [ "$port" != none ]; then
  case "$port" in
    '' | *[!0-9]* | 0*) bad ;;
  esac
  [ "${#port}" -le 5 ] && [ "$port" -le 65535 ] || bad
fi

tmp="$dir/.api-proxy.conf.$$"
{
  echo "# Written by $me from HOMEPAD_API_UPSTREAM."
  echo "# The same /api/ block as compose.yaml's web service. It adds no header,"
  echo "# so the server block's security headers apply to /api responses too."
  echo '# ^~: an /api/ path wins over the static-asset regex location (.png, .js…).'
  echo 'location ^~ /api/ {'
  echo '  # A restore can be up to 16 MB (SPEC-backup-import AC-027).'
  echo '  client_max_body_size 16m;'
  echo "  proxy_pass $value;"
  echo '  proxy_http_version 1.1;'
  echo '  proxy_set_header Host $host;'
  echo '  proxy_set_header X-Real-IP $remote_addr;'
  echo '  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;'
  echo '  proxy_set_header X-Forwarded-Proto $scheme;'
  echo '  proxy_set_header X-Forwarded-Host $host;'
  echo '}'
} >"$tmp"
mv "$tmp" "$dir/api-proxy.conf"
echo "$me: /api/ goes to $value"
