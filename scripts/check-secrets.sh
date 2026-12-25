#!/bin/sh
set -eu

repo_root=$(git rev-parse --show-toplevel)
scanner=${GITLEAKS_BIN:-gitleaks}
if ! command -v "$scanner" >/dev/null 2>&1; then
  echo "Install Gitleaks 8.30.1 or set GITLEAKS_BIN to its executable path." >&2
  exit 2
fi

mode=${1:-tree}
scan_dir=$(mktemp -d "${TMPDIR:-/tmp}/studio-crm-secret-scan.XXXXXX")
trap 'rm -rf "$scan_dir"' EXIT HUP INT TERM
umask 077
touch "$scan_dir/empty-ignore"
set -- --config "$repo_root/.gitleaks.toml" --redact=100 --no-banner --no-color \
  --ignore-gitleaks-allow --gitleaks-ignore-path "$scan_dir/empty-ignore" --max-archive-depth=3

case "$mode" in
  staged)
    "$scanner" git "$repo_root" --pre-commit --staged "$@"
    ;;
  history)
    "$scanner" git "$repo_root" --log-opts="--all --full-history" "$@"
    ;;
  tree)
    # Include current tracked files and new, non-ignored files; never copy .git,
    # ignored environment files, output exports, dependencies, or build output.
    python3 - "$repo_root" "$scan_dir/tree" <<'PY'
import os
from pathlib import Path
import shutil
import subprocess
import sys

root, snapshot = map(Path, sys.argv[1:])
snapshot.mkdir()
paths = subprocess.check_output(
    ['git', 'ls-files', '--cached', '--others', '--exclude-standard', '-z'], cwd=root
)
for raw in paths.split(b'\0'):
    if not raw:
        continue
    relative = Path(os.fsdecode(raw))
    source, target = root / relative, snapshot / relative
    if source.is_symlink():
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(os.readlink(source))
    elif source.is_file():
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, target)
PY
    "$scanner" dir "$scan_dir/tree" "$@"
    ;;
  *)
    echo "Usage: scripts/check-secrets.sh [tree|staged|history]" >&2
    exit 2
    ;;
esac
