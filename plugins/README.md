# Third-party plugins

## dsh-purge-community v1.7.26

This directory is a source snapshot of the `dsh-purge-community` plugin that is currently installed and loaded in the local DSH profile.

- Author: kingcharleslzy-ai
- Upstream: https://github.com/kingcharleslzy-ai/dsh-purge
- Original upstream: https://github.com/YuJunZhiXue/dsh-purge
- License: MIT (see `dsh-purge-community/LICENSE` and `NOTICE.md`)
- Snapshot date: 2026-12-16
- Version: 1.7.26

The extract matches the installed profile package. The installed copy has a local extension not present in the upstream tarball: `lib/patches/extra.mjs`, wired into `lib/patches/index.mjs`. That local extension is included so the snapshot matches the plugin currently in use.

Excluded from this source snapshot: `node_modules`, local runtime state, backups, logs, and the user's runtime `prompt-inject.md` / settings files. Those are not part of the distributable plugin source.

This plugin is a separate MIT-licensed component; the repository's root MIT license does not override the notices and licenses bundled inside this directory.

The repository root `install.sh` reads this directory, packs it, installs it into the current DSH profile, and then starts the local app.
