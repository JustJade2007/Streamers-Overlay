# Stream Chat Overlay

A keyless, customizable Windows desktop overlay for unified **Twitch, Kick, YouTube, and TikTok** live chat and stream event alerts.

## Features

- **Keyless Multi-Platform Chat**: Connect using one or multiple channel usernames or handles per platform simultaneously—no OAuth tokens, client secrets, or API keys required. YouTube automatically checks and polls multiple concurrent live streams on each channel (e.g., dual Landscape + Portrait streams) with low-latency Live Chat polling (`0.5s`–`5.0s`, `1.0s` default) and displays a customizable phone icon next to names from streams titled `"Portrait"`.
- **Click-Through Overlay Windows**:
  - **Chat Overlay**: Always-on-top, transparent, movable, resizable, and click-through locked by default.
  - **Alerts Window**: Separate always-on-top, transparent window for followers, subscribers, gifted subs, donations/bits/gifts/Super Chats, and raids/hosts.
  - **Viewer Count Overlay**: Transparent pill bar showing live viewer counts per connected platform (summing concurrent YouTube streams together) plus an optional combined total.
  - Toggle lock/unlock anytime via the system tray, Settings window, or global hotkey (`Ctrl+Shift+L` by default).
- **Custom Icons, Badges, Regulars & VIP Highlights**: Built-in crisp SVG icons for all 4 platforms plus `Broadcaster`, `Moderator`, `VIP`, `Subscriber`, `Founder`, `Top Donator`, `Regular`, `Portrait Stream`, and `Verified` badges—each customizable in color, visibility, size, or replaceable with your own PNG/SVG/GIF image. Manually add Regulars per platform for a dedicated badge and message highlight, plus a separate highlight toggle for VIPs.
- **Customizable Chat Lifecycle & Styling**: Configure max visible messages, auto-fade duration, flow direction, layout style (`Cards`, `Compact`, `Minimal`), animation, fonts, colors, opacity, corner radius, inline platform emotes (Twitch, Kick, YouTube, TikTok), and full-color Unicode emojis.
- **Silence-Aware Chat Chime & Alert Sounds**: Plays a subtle built-in chime (or custom MP3/WAV/OGG file) only when a new chat message arrives after `20+` seconds of silence (configurable), plus independent sound options for alerts.
- **Optional TTS Bot (Off by Default)**: Enable command-based (`!tts`) or automatic Text-to-Speech filtered by platform and user roles (Subscribers, VIPs, Followers, Moderators, Top Donators, etc.), with customizable Windows voice, speed, pitch, cooldowns, optional username number stripping, automatic emote/emoji stripping, and word/link filters.

## Running the App

- **Portable Executable**: Run `dist\StreamChatOverlay.exe` (or double-click `Launch-StreamChatOverlay.bat`).
- **From Source**:
  ```bash
  npm install
  npm start
  ```

## Building the Windows Executable

```bash
npm run build
```

This generates `dist\StreamChatOverlay.exe`.

On pushes or pull request merges to the `release` branch that modify executable-affecting files (`src/**`, `assets/**`, `package.json`, `package-lock.json`, or `jade-project.json`) — or when triggered manually via `workflow_dispatch` — `.github/workflows/release.yml` automatically runs tests, builds `dist\StreamChatOverlay.exe`, extracts release notes from `CHANGELOG.md` via `scripts/extract-release-notes.js`, signs with Ed25519 when `JADE_SIGNING_PRIVATE_KEY` is configured, and publishes a GitHub Release tagged `v<version>` with title `Stream Chat Overlay v<version>` (documentation-only edits such as `README.md` are skipped).

## Running Tests

```bash
npm test
```
