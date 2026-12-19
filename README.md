# Stream Chat Overlay

A keyless, customizable Windows and Linux desktop overlay for unified **Twitch, Kick, YouTube, and TikTok** live chat and stream event alerts.

## Examples

### Chat Overlay

![Chat Overlay Example](docs/examples/chat-overlay.png)

### Alerts Window

![Alerts Window Example](docs/examples/alerts-overlay.png)

### Viewer Count Overlay

![Viewer Count Overlay Example](docs/examples/viewer-count-overlay.png)

## Features

- **Keyless Multi-Platform Chat**: Connect using only your channel usernames or handles—no OAuth tokens, client secrets, or API keys required. YouTube automatically checks and polls multiple concurrent live streams on a channel (e.g., dual Landscape + Portrait streams) with low-latency Live Chat polling (`0.5s`–`5.0s`, `1.0s` default) and displays a customizable phone icon next to names from streams titled `"Portrait"`.
- **Click-Through Overlay Windows**:
  - **Chat Overlay**: Always-on-top, transparent, movable, resizable, and click-through locked by default.
  - **Alerts Window**: Separate always-on-top, transparent window for followers, subscribers, gifted subs, donations/bits/gifts/Super Chats, raids/hosts, and Twitch Channel Point redemptions.
  - **Channel Point Redemptions (Twitch Silly Rewards Integration)**: Dedicated Settings tab that detects when [Twitch Silly Rewards](https://github.com/JustJade2007/twitchsillyrewards) is running locally (`http://localhost:<OverlayPort>`) and displays all Channel Point redemptions in the Alerts Window—with customizable badge label, accent color, display duration override, detail toggles (reward title, point cost, viewer input), and sound options. Expects `GET /api/redemptions` (returning `{ redemptions: [...] }` or an array of redemption objects with `id`, `rewardTitle`, `cost`, `viewerName`, `userInput`, `redeemedAt`), with automatic fallback to `/overlay/state` on v0.1.9.
  - **Viewer Count Overlay**: Transparent pill bar showing live viewer counts per connected platform (summing concurrent YouTube streams together) plus an optional combined total.
  - Toggle lock/unlock anytime via the system tray, Settings window, or global hotkey (`Ctrl+Shift+L` by default).
- **Custom Icons, Badges, Regulars & VIP Highlights**: Built-in crisp SVG icons for all 4 platforms plus `Broadcaster`, `Moderator`, `VIP`, `Subscriber`, `Founder`, `Top Donator`, `Regular`, `Portrait Stream`, and `Verified` badges—each customizable in color, visibility, size, or replaceable with your own PNG/SVG/GIF image. Manually add Regulars per platform for a dedicated badge and message highlight, plus a separate highlight toggle for VIPs.
- **Customizable Chat Lifecycle & Styling**: Configure max visible messages, auto-fade duration, flow direction, layout style (`Cards`, `Compact`, `Minimal`), animation, fonts, colors, opacity, and corner radius.
- **Silence-Aware Chat Chime & Alert Sounds**: Plays a subtle built-in chime (or custom MP3/WAV/OGG file) only when a new chat message arrives after `20+` seconds of silence (configurable), plus independent sound options for alerts.
- **Optional TTS Bot (Off by Default)**: Enable command-based (`!tts`) or automatic Text-to-Speech filtered by platform and user roles (Subscribers, VIPs, Followers, Moderators, Top Donators, etc.), with customizable system voice, speed, pitch, cooldowns, and word/link filters.

## Running the App

### Windows
- **Standalone Auto-Updating Bundle (Recommended)**: Run `dist\standalone\JadeUpdater.exe` (or double-click `Launch-StreamChatOverlay.bat`). On launch, `JadeUpdater.exe` verifies local Ed25519 manifests and executable SHA-256, automatically installs newer signed GitHub releases, and supports rollback and GitHub issue reporting.
- **Portable Executable**: Run `dist\StreamChatOverlay.exe` directly. On startup, the executable checks GitHub Releases for newer Ed25519-signed releases, verifies the SHA-256 digest of the downloaded binary, updates itself, and relaunches automatically (you can also trigger checks or report issues from the Settings sidebar or system tray).

### Linux
- **AppImage**: Download `StreamChatOverlay.AppImage` from GitHub Releases (or build it locally), make it executable (`chmod +x StreamChatOverlay.AppImage`), and run `./StreamChatOverlay.AppImage` (or run `./Launch-StreamChatOverlay.sh`).
- **Debian / Ubuntu (`.deb`)**: Install `StreamChatOverlay.deb` with `sudo apt install ./StreamChatOverlay.deb` and launch `StreamChatOverlay` from your application menu or terminal.
- **Note on Linux Compositors & Wayland**: Transparent, click-through overlay windows and global hotkeys (`Ctrl+Shift+L`) work best under an X11/XWayland session with a compositor enabled. On desktops without a StatusNotifier/AppIndicator system tray, closing the Settings window exits the application cleanly.

### From Source
```bash
npm install
npm start
```

## Building, Signing & Packaging

```bash
npm run build        # Windows portable EXE -> dist/StreamChatOverlay.exe
npm run build:linux  # Linux AppImage + .deb -> dist/StreamChatOverlay.AppImage, dist/StreamChatOverlay.deb
```

GitHub Releases (`.github/workflows/release.yml` and `.github/workflows/jade-release-sign.yml`) automatically build and publish both Windows (`StreamChatOverlay.exe`) and Linux (`StreamChatOverlay.AppImage`, `StreamChatOverlay.deb`) artifacts.

To sign the release manifest and generate the wrapped `JadeUpdater.exe` bundle (`dist\standalone\`) locally using Just Jade Launcher:

```bash
npm run sign
```

Or specify custom paths:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\sign-and-wrap.ps1 -LauncherDir "path\to\Jade's Launcher" -KeyPath "path\to\ed25519.priv"
```

Release signing configuration lives in `jade-project.json` (app ID `stream-chat-overlay`), and `.github/workflows/jade-release-sign.yml` automatically signs and publishes `StreamChatOverlay.exe`, `jade-release.json`, and `jade-release.json.sig` whenever a `v*` tag is pushed.

## Running Tests

```bash
npm test
```
