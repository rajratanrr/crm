# Preventing credential exposure

Keep real credentials in ignored local environment files or the hosting provider's environment settings. Browser variables prefixed with `VITE_` are public and must never contain secrets. Database URLs, signing keys, account passwords, exports, and database backups do not belong in Git.

Install [Gitleaks 8.30.1](https://github.com/gitleaks/gitleaks/releases/tag/v8.30.1), or set `GITLEAKS_BIN` to the installed executable. The checks run locally and do not validate credentials against any service. All scanner output is redacted.

```sh
scripts/check-secrets.sh tree     # Current tracked and non-ignored new files
scripts/check-secrets.sh staged   # Changes staged for the next commit
scripts/check-secrets.sh history  # Every locally available Git ref and commit
python3 scripts/test-secret-scanning.py
```

The repository rules extend Gitleaks with database URLs, low-entropy signing secrets, Render environment values, and literal passwords passed to bcrypt. Empty environment values and the exact localhost placeholder in `backend/.env.example` are safe. Tests may allow a specific nonproduction value only within the exact fixture file that needs it; do not add blanket exclusions for configuration files or environment examples.

The GitHub workflow fetches complete history and scans both the current tree and all fetched Git refs on pushes and pull requests. This also catches a credential introduced and then removed in an earlier commit. Old leaks must be rotated and removed from every affected ref, even when the current tree is clean. A clean scan cannot prove that no unknown secret exists.

To enable the optional local commit hook, first check your current hook configuration:

```sh
git config --get core.hooksPath
```

If you do not already use hooks, enable this repository's hook:

```sh
git config --local core.hooksPath .githooks
```

If hooks already exist, add `scripts/check-secrets.sh staged` to the existing pre-commit flow instead. The hook fails closed when Gitleaks is unavailable. The check and hook do not start the application, connect to the database, or deploy anything.

After an exposure, first revoke or rotate the affected credentials in coordination with every service using them. Removing text or making a repository private does not invalidate credentials or erase copies. Coordinate any Git history rewrite and remote update with collaborators and automatic deployment settings; do not force-push production branches as an unplanned cleanup step.
