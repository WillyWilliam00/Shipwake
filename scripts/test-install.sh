#!/bin/sh
# End-to-end test of the release bundle, install.sh, update, rollback and uninstall, in a temporary HOME
# (`npm run test:install`, CI's install job). Builds the bundle of package.json's version and a fake older one
# (0.0.1), serves them from a local folder laid out like GitHub Releases plus a fake releases API, and runs
# everything against that. Never touches the real HOME.
#
# Ports: SHIPWAKE_INSTALL_TEST_PORT (8797) for the release server, +1 for Shipwake itself.
# SHIPWAKE_INSTALL_TEST_BUNDLES=<dir> uses bundles built before (<dir>/new and <dir>/old, from scripts/bundle.ts), so
# that CI can build them with a newer Node than the one it tests the install with.
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
port=${SHIPWAKE_INSTALL_TEST_PORT:-8797}
app_port=$((port + 1))
version=$(node -p "require('$root/package.json').version")
old=0.0.1

work=$(mktemp -d "${TMPDIR:-/tmp}/shipwake-install-test.XXXXXX")
server=""
shipwake_pid=""
cleanup() {
  [ -z "$shipwake_pid" ] || kill "$shipwake_pid" 2>/dev/null || true
  [ -z "$server" ] || kill "$server" 2>/dev/null || true
  rm -rf "$work"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

step() { printf '\n== %s\n' "$*"; }
fail() {
  printf 'FAIL: %s\n' "$*" >&2
  exit 1
}
expect_eq() { [ "$1" = "$2" ] || fail "$3: expected '$2', got '$1'"; }

# the node on PATH now (a version manager's shim may depend on HOME)
node_dir=$(dirname "$(node -p process.execPath)")

# a clean, isolated user: no gh login (attestation checks are skipped), no XDG overrides
export HOME="$work/home"
mkdir -p "$HOME"
unset XDG_CONFIG_HOME XDG_DATA_HOME SHIPWAKE_CONFIG SHIPWAKE_DB GH_TOKEN GITHUB_TOKEN GH_ENTERPRISE_TOKEN
export GH_CONFIG_DIR="$work/gh"
export PATH="$HOME/.local/bin:$node_dir:$PATH"
app="$HOME/.local/share/shipwake/app"

bundles=${SHIPWAKE_INSTALL_TEST_BUNDLES:-}
if [ -z "$bundles" ]; then
  step "bundles $version and $old"
  bundles="$work"
  node --experimental-strip-types --disable-warning=ExperimentalWarning "$root/scripts/bundle.ts" --out "$work/new" \
    ${SHIPWAKE_SKIP_FRONTEND_BUILD:+--skip-frontend-build}
  node --experimental-strip-types --disable-warning=ExperimentalWarning "$root/scripts/bundle.ts" --out "$work/old" \
    --version "$old" --skip-frontend-build
fi
{ [ -f "$bundles/new/shipwake-$version.tar.gz" ] && [ -f "$bundles/old/shipwake-$old.tar.gz" ]; } ||
  fail "no bundles shipwake-$version and shipwake-$old in $bundles/new and $bundles/old"

step "a local copy of GitHub Releases"
site="$work/site"
base="http://127.0.0.1:$port/releases"
for v in "$old" "$version"; do
  dir="$site/releases/download/v$v"
  mkdir -p "$dir"
  if [ "$v" = "$old" ]; then cp "$bundles/old/"* "$dir/"; else cp "$bundles/new/"* "$dir/"; fi
done
mkdir -p "$site/releases/latest" "$site/api" "$site/bad/latest/download"
cp -R "$site/releases/download/v$version" "$site/releases/latest/download"
# a release whose SHA256SUMS does not match its archive
cp "$bundles/new/shipwake-$version.tar.gz" "$site/bad/latest/download/"
sed 's/^[0-9a-f]*/'"$(printf '%064d' 0)"'/' "$bundles/new/SHA256SUMS" >"$site/bad/latest/download/SHA256SUMS"
asset() { printf '{"name":"%s","browser_download_url":"%s/download/v%s/%s"}' "$2" "$base" "$1" "$2"; }
release() {
  printf '{"tag_name":"v%s","draft":false,"prerelease":false,"body":"Notes of %s.","assets":[%s,%s,%s]}' \
    "$1" "$1" "$(asset "$1" "shipwake-$1.tar.gz")" "$(asset "$1" SHA256SUMS)" "$(asset "$1" install.sh)"
}
printf '[%s,%s]\n' "$(release "$version")" "$(release "$old")" >"$site/api/releases"
python3 -m http.server "$port" --bind 127.0.0.1 --directory "$site" >"$work/http.log" 2>&1 &
server=$!
i=0
until curl -fs "$base/latest/download/SHA256SUMS" >/dev/null 2>&1; do
  i=$((i + 1))
  [ "$i" -lt 50 ] || fail "the release server did not start"
  sleep 0.1
done
export SHIPWAKE_DOWNLOAD_URL="$base"
export SHIPWAKE_RELEASES_API="http://127.0.0.1:$port/api/releases"

step "install.sh refuses a checksum mismatch"
if SHIPWAKE_DOWNLOAD_URL="http://127.0.0.1:$port/bad" sh "$root/install.sh" --yes >"$work/bad.log" 2>&1; then
  fail "install.sh installed an archive with a wrong checksum"
fi
grep -q "checksum mismatch" "$work/bad.log" || fail "no checksum message: $(cat "$work/bad.log")"
[ ! -e "$app/current" ] || fail "a refused install left app/current"

step "install.sh --version $old"
sh "$root/install.sh" --version "$old" --yes
expect_eq "$(shipwake --version)" "shipwake $old (release)" "shipwake --version"
expect_eq "$(readlink "$app/current")" "$old" "app/current"
expect_eq "$(readlink "$HOME/.local/bin/shipwake")" "$app/current/bin/shipwake" "the shipwake link"

step "demo database and the server"
shipwake demo >/dev/null
shipwake --demo search webhook >/dev/null
shipwake start --local --port "$app_port" >"$work/start.log" 2>&1 &
shipwake_pid=$!
i=0
until curl -fs "http://127.0.0.1:$app_port/api/health" >/dev/null 2>&1; do
  i=$((i + 1))
  [ "$i" -lt 100 ] || fail "shipwake start did not answer: $(cat "$work/start.log")"
  sleep 0.1
done
curl -fs "http://127.0.0.1:$app_port/api/health" | grep -q '"ok"' || fail "/api/health"
curl -fs "http://127.0.0.1:$app_port/" | grep -q '<div id="root">' || fail "the index page"
kill -INT "$shipwake_pid"
wait "$shipwake_pid" || fail "shipwake start did not stop cleanly on Ctrl+C"
shipwake_pid=""
[ -f "$HOME/.local/share/shipwake/shipwake.db" ] || fail "shipwake start created no database"
[ -f "$HOME/.config/shipwake/config.toml" ] || fail "shipwake start created no config"

step "update --check, update, rollback"
code=0
shipwake update --check >"$work/check.log" || code=$?
expect_eq "$code" 3 "shipwake update --check exit code"
grep -q "Notes of $version" "$work/check.log" || fail "update --check shows no release notes"
shipwake update
expect_eq "$(shipwake --version)" "shipwake $version (release)" "after update"
expect_eq "$(readlink "$app/previous")" "$old" "app/previous"
shipwake update | grep -q "up to date" || fail "a second update is not a no-op"
shipwake update --rollback
expect_eq "$(shipwake --version)" "shipwake $old (release)" "after rollback"
shipwake update --rollback
expect_eq "$(shipwake --version)" "shipwake $version (release)" "after rolling forward again"

step "install.sh piped from curl reinstalls the latest"
curl -fsSL "$base/latest/download/install.sh" | sh -s -- --yes
expect_eq "$(shipwake --version)" "shipwake $version (release)" "after reinstalling"

step "uninstall keeps the data"
shipwake uninstall
[ ! -e "$app" ] || fail "uninstall left $app"
{ [ ! -e "$HOME/.local/bin/shipwake" ] && [ ! -L "$HOME/.local/bin/shipwake" ]; } || fail "uninstall left the shipwake link"
[ -f "$HOME/.local/share/shipwake/shipwake.db" ] || fail "uninstall removed the database"
[ -f "$HOME/.config/shipwake/config.toml" ] || fail "uninstall removed the config"

step "uninstall --purge removes the data"
sh "$root/install.sh" --yes >/dev/null
code=0
shipwake uninstall --purge </dev/null >/dev/null 2>&1 || code=$?
expect_eq "$code" 2 "uninstall --purge without --yes and without a terminal"
shipwake uninstall --purge --yes >/dev/null
[ ! -e "$HOME/.local/share/shipwake" ] || fail "--purge left the data folder"
[ ! -e "$HOME/.config/shipwake" ] || fail "--purge left the config folder"

printf '\ninstall test passed\n'
