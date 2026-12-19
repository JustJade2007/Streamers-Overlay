# Security Policy

## Architecture & Credential Handling

- **No API Keys or Secrets Stored**: Stream Chat Overlay connects using public channel identifiers (usernames/handles) only and never asks for or stores OAuth tokens, stream keys, or passwords.
- **Localhost-Only Companion Polling**: The optional Channel Point Redemptions integration performs read-only HTTP `GET` requests exclusively to `http://localhost:<port>` to read status and redemption events from Twitch Silly Rewards, without storing or transmitting Twitch OAuth credentials.
- **Process Isolation**: Electron renderer windows run with `contextIsolation: true` and `nodeIntegration: false`, exposing only a minimal typed IPC bridge in `src/main/preload.js`.
- **XSS Prevention**: Incoming chat usernames, messages, and alert details are rendered strictly via `textContent` rather than raw HTML interpolation.
- **Local Configuration**: User preferences and custom uploaded assets are stored locally in the OS application data directory (`settings.json`) and excluded from version control. Companion port discovery checks `%LOCALAPPDATA%\TwitchSillyRewards\config.json` on Windows and `$XDG_CONFIG_HOME` / `$XDG_DATA_HOME` on Linux/macOS.
- **Cryptographic Release & Auto-Update Verification**: Built-in startup updates (`src/main/jadeUpdater.js`) and `JadeUpdater.exe` verify detached **Ed25519** signatures (`jade-release.json.sig` and `app.jade.json.sig`) against the embedded publisher public key, enforce **SHA-256** binary digest matching before applying updates, validate cross-app binding (`appId`, `repo`, `executableName`, safe `.exe` filenames), enforce SemVer anti-downgrade ordering, and restrict downloads to HTTPS URLs. On Linux, manual update checks verify the signed GitHub Release and open the release page in the user's browser rather than executing Windows-only swap scripts. Private signing keys (`*.priv`, `.keys/`) are never committed to source control.

## Reporting a Vulnerability

If you discover a security issue, please report it privately to the repository maintainer with steps to reproduce rather than opening a public issue.
