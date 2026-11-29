#!/bin/sh
# DEVLOOM installer — downloads the latest VSIX from GitHub Releases and
# installs it into the first VS Code-family editor found on PATH.
#
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/Abolfazlrwm/Devloom/main/scripts/install.sh | sh
#
# Works on macOS, Linux, WSL and Git Bash. Windows users: download the
# latest devloom-<version>.vsix from the Releases page and use
# "Install from VSIX..." in the Extensions view.
set -eu

repo=Abolfazlrwm/Devloom

# Locate an editor CLI (VS Code, VSCodium, ...).
editor=
for candidate in code codium code-oss; do
  if command -v "$candidate" >/dev/null 2>&1; then
    editor=$candidate
    break
  fi
done
if [ -z "$editor" ]; then
  echo "error: no editor CLI found (looked for: code, codium, code-oss)." >&2
  echo "Install VS Code (https://code.visualstudio.com), launch it once and run" >&2
  echo "'Install code command in PATH' from the command palette, then retry." >&2
  exit 1
fi

# Resolve the latest release tag by following the redirect — avoids the
# rate-limited GitHub API entirely.
tag=$(
  curl -fsSLI -o /dev/null -w '%{url_effective}' \
    "https://github.com/$repo/releases/latest" |
    sed 's#.*/tag/##'
)
version=${tag#v}
if [ -z "$version" ]; then
  echo "error: could not resolve the latest DEVLOOM release tag." >&2
  echo "Visit https://github.com/$repo/releases and install the VSIX manually." >&2
  exit 1
fi

asset="https://github.com/$repo/releases/download/$tag/devloom-$version.vsix"
tmp="${TMPDIR:-/tmp}/devloom-$version.vsix"

echo "Downloading devloom $version ..."
curl -fsSL -o "$tmp" "$asset"
echo "Installing into $editor ..."
"$editor" --install-extension "$tmp"
rm -f "$tmp"

echo "Done. Open VS Code and click the heartbeat icon in the activity bar."
