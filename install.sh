#!/bin/sh
# Install Shipwake from a GitHub Release, for the current user (no sudo). Linux and macOS.
#
#   curl -fsSL https://github.com/WillyWilliam00/Shipwake/releases/latest/download/install.sh | sh
#   sh install.sh [--version X.Y.Z] [--prefix DIR] [--yes]
#
# It downloads shipwake-<version>.tar.gz and SHA256SUMS, checks the checksum, checks the GitHub artifact attestation
# when gh is installed and logged in, extracts the archive to <prefix>/share/shipwake/app/<version>, switches
# app/current to it (the version it replaces stays as app/previous for `shipwake update --rollback`) and links
# <prefix>/bin/shipwake. The prefix is ~/.local by default. Running it again is safe. The database
# (~/.local/share/shipwake/shipwake.db) and the config (~/.config/shipwake) are never touched.
#
# SHIPWAKE_DOWNLOAD_URL replaces https://github.com/WillyWilliam00/Shipwake/releases (tests serve a local folder with
# the same layout: latest/download/<file> and download/v<version>/<file>).
set -eu

REPO="WillyWilliam00/Shipwake"
NODE_MIN="22.16.0"
base="${SHIPWAKE_DOWNLOAD_URL:-https://github.com/$REPO/releases}"
version=""
prefix="${HOME:?HOME is not set}/.local"
yes=0

say() { printf '%s\n' "$*"; }
err() { printf 'shipwake install: %s\n' "$*" >&2; }
die() {
  err "$*"
  exit 1
}

usage() {
  cat <<'EOF'
Usage: install.sh [--version X.Y.Z] [--prefix DIR] [--yes]

  --version X.Y.Z  install this release instead of the latest
  --prefix DIR     install under DIR (DIR/share/shipwake/app and DIR/bin/shipwake); default ~/.local
  --yes            do not ask for confirmation
EOF
}

while [ $# -gt 0 ]; do
  case $1 in
    --version)
      [ $# -ge 2 ] || die "--version needs a value"
      version=${2#v}
      shift 2
      ;;
    --version=*)
      version=${1#--version=}
      version=${version#v}
      shift
      ;;
    --prefix)
      [ $# -ge 2 ] || die "--prefix needs a value"
      prefix=$2
      shift 2
      ;;
    --prefix=*)
      prefix=${1#--prefix=}
      shift
      ;;
    -y | --yes)
      yes=1
      shift
      ;;
    -h | --help)
      usage
      exit 0
      ;;
    *)
      usage >&2
      die "unknown option: $1"
      ;;
  esac
done

if [ -n "$version" ]; then
  case $version in
    *[!0-9.]* | .* | *. | *..*) die "--version must look like 1.2.3 (got $version)" ;;
  esac
fi
case $prefix in
  /*) ;;
  *) prefix="$(pwd)/$prefix" ;;
esac
app="$prefix/share/shipwake/app"
bindir="$prefix/bin"

# ------------------------------------------------------------------ requirements

if ! command -v node >/dev/null 2>&1; then
  err "Node.js $NODE_MIN or newer is required and was not found on PATH."
  err "Install it from https://nodejs.org/ (on macOS also: brew install node), or with a version manager:"
  err "  mise use -g node@lts   or   nvm install --lts"
  exit 1
fi
node_version=$(node -p 'process.versions.node' 2>/dev/null || echo 0.0.0)
major=${node_version%%.*}
rest=${node_version#*.}
minor=${rest%%.*}
if [ "$major" -lt 22 ] || { [ "$major" -eq 22 ] && [ "$minor" -lt 16 ]; }; then
  die "Node.js $NODE_MIN or newer is required (found $node_version). Update it from https://nodejs.org/ (or: mise use -g node@lts, nvm install --lts)."
fi

if command -v curl >/dev/null 2>&1; then
  download() { curl -fsSL --retry 3 -o "$2" "$1"; }
elif command -v wget >/dev/null 2>&1; then
  download() { wget -q -O "$2" "$1"; }
else
  die "curl or wget is required to download Shipwake"
fi

# GNU coreutils (Linux) has sha256sum; macOS has shasum (Perl) instead.
if command -v sha256sum >/dev/null 2>&1; then
  sha256() { sha256sum "$1" | cut -d ' ' -f 1; }
elif command -v shasum >/dev/null 2>&1; then
  sha256() { shasum -a 256 "$1" | cut -d ' ' -f 1; }
else
  die "sha256sum or shasum is required to verify the download"
fi

command -v tar >/dev/null 2>&1 || die "tar is required to extract Shipwake"

# rename(2) replaces a symlink in one step. `mv` cannot do it portably (GNU needs -T, BSD mv follows a link to a
# directory and moves into it), and `ln -sfn` (GNU) / `ln -sfh` (BSD) remove and recreate it; Node is there anyway.
replace() { node -e 'require("node:fs").renameSync(process.argv[1], process.argv[2])' "$1" "$2"; }

tmp=$(mktemp -d "${TMPDIR:-/tmp}/shipwake-install.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# ------------------------------------------------------------------ find and download the release

if [ -n "$version" ]; then
  url="$base/download/v$version"
else
  url="$base/latest/download"
fi
download "$url/SHA256SUMS" "$tmp/SHA256SUMS" || die "cannot download $url/SHA256SUMS${version:+ (is $version a Shipwake release?)}"
archive=$(sed -n 's/^[0-9a-f]\{64\}  \(shipwake-[0-9][0-9.]*\.tar\.gz\)$/\1/p' "$tmp/SHA256SUMS" | head -n 1)
[ -n "$archive" ] || die "$url/SHA256SUMS lists no Shipwake archive"
found=${archive#shipwake-}
found=${found%.tar.gz}
if [ -n "$version" ] && [ "$found" != "$version" ]; then
  die "$url/SHA256SUMS is for $found, not $version"
fi
version=$found

current=""
if [ -L "$app/current" ]; then
  current=$(readlink "$app/current")
fi
if [ "$current" = "$version" ]; then
  say "Shipwake $version is already installed in $app; installing it again."
else
  say "Installing Shipwake $version into $app${current:+ (replacing $current, kept for shipwake update --rollback)}."
fi
if [ "$yes" -eq 0 ] && [ -r /dev/tty ] && [ -w /dev/tty ] && (: </dev/tty) 2>/dev/null; then
  printf 'Continue? [Y/n] ' >/dev/tty
  read -r answer </dev/tty || answer=""
  case $answer in
    "" | y | Y | yes | YES) ;;
    *) die "cancelled" ;;
  esac
fi

say "Downloading $archive"
download "$url/$archive" "$tmp/$archive" || die "cannot download $url/$archive"

# ------------------------------------------------------------------ verify

want=$(sed -n "s/^\([0-9a-f]\{64\}\)  $archive\$/\1/p" "$tmp/SHA256SUMS")
have=$(sha256 "$tmp/$archive")
[ "$have" = "$want" ] || die "checksum mismatch for $archive (expected $want, got $have): not installed"
say "Checksum ok (SHA-256)."

if command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
  if gh attestation verify "$tmp/$archive" --repo "$REPO" >"$tmp/attestation.log" 2>&1; then
    say "Attestation ok: built by $REPO's release workflow."
  else
    cat "$tmp/attestation.log" >&2
    die "the attestation of $archive does not verify: not installed"
  fi
else
  say "Attestation check skipped (needs gh, logged in). Verify by hand: gh attestation verify $archive --repo $REPO"
fi

# ------------------------------------------------------------------ install

mkdir -p "$tmp/x"
# both GNU and BSD tar detect gzip with -z
tar -xzf "$tmp/$archive" -C "$tmp/x"
src="$tmp/x/shipwake-$version"
{ [ -x "$src/bin/shipwake" ] && [ -f "$src/VERSION" ]; } || die "$archive does not contain shipwake-$version/bin/shipwake"
[ "$(cat "$src/VERSION")" = "$version" ] || die "$archive contains version $(cat "$src/VERSION"), not $version"

mkdir -p "$app"
if [ -e "$app/$version" ]; then
  # reinstall: move the old copy aside first so that the folder is never half-written
  old="$app/.old-$version.$$"
  mv "$app/$version" "$old"
  mv "$src" "$app/$version"
  rm -rf "$old"
else
  mv "$src" "$app/$version"
fi

if [ -n "$current" ] && [ "$current" != "$version" ] && [ -d "$app/$current" ]; then
  ln -s "$current" "$app/.previous.$$"
  replace "$app/.previous.$$" "$app/previous"
fi
ln -s "$version" "$app/.current.$$"
replace "$app/.current.$$" "$app/current"

# keep the current and the previous version only
previous=""
if [ -L "$app/previous" ]; then
  previous=$(readlink "$app/previous")
fi
for dir in "$app"/*/; do
  name=$(basename "$dir")
  case $name in
    current | previous | "$version" | "$previous") ;;
    *) [ -L "${dir%/}" ] || rm -rf "${dir%/}" ;;
  esac
done

mkdir -p "$bindir"
link="$bindir/shipwake"
if [ -e "$link" ] && [ ! -L "$link" ]; then
  err "$link exists and is not a link: left alone. Run Shipwake as $app/current/bin/shipwake, or move it away and run this script again."
  link=""
else
  ln -s "$app/current/bin/shipwake" "$bindir/.shipwake.$$"
  replace "$bindir/.shipwake.$$" "$link"
  # where the link is, for shipwake uninstall
  printf '%s\n' "$link" >"$app/bin-link"
fi

# ------------------------------------------------------------------ next steps

say ""
say "Shipwake $version is installed."
cmd="shipwake"
if [ -z "$link" ]; then
  cmd="$app/current/bin/shipwake"
else
  case ":${PATH:-}:" in
    *":$bindir:"*) ;;
    *)
      cmd="$link"
      say "$bindir is not on your PATH. Add it to your shell profile (~/.profile, ~/.bashrc or ~/.zshrc):"
      say "  export PATH=\"$bindir:\$PATH\""
      say "then open a new terminal."
      ;;
  esac
fi
say "Next: $cmd start"
