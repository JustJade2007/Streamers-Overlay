# Stream Chat Overlay

A keyless, customizable Windows desktop overlay for unified **Twitch, Kick, YouTube, and TikTok** live chat and stream event alerts.

## Features

- **Keyless Multi-Platform Chat**: Connect using only your channel usernames or handles—no OAuth tokens, client secrets, or API keys required. YouTube automatically checks and polls multiple concurrent live streams on a channel (e.g., dual Landscape + Portrait streams) with low-latency Live Chat polling (`0.5s`–`5.0s`, `1.0s` default) and displays a customizable phone icon next to names from streams titled `"Portrait"`.
- **Click-Through Overlay Windows**:
  - **Chat Overlay**: Always-on-top, transparent, movable, resizable, and click-through locked by default.
  - **Alerts Window**: Separate always-on-top, transparent window for followers, subscribers, gifted subs, donations/bits/gifts/Super Chats, and raids/hosts.
  - **Viewer Count Overlay**: Transparent pill bar showing live viewer counts per connected platform (summing concurrent YouTube streams together) plus an optional combined total.
  - Toggle lock/unlock anytime via the system tray, Settings window, or global hotkey (`Ctrl+Shift+L` by default).
- **Custom Icons, Badges, Regulars & VIP Highlights**: Built-in crisp SVG icons for all 4 platforms plus `Broadcaster`, `Moderator`, `VIP`, `Subscriber`, `Founder`, `Top Donator`, `Regular`, `Portrait Stream`, and `Verified` badges—each customizable in color, visibility, size, or replaceable with your own PNG/SVG/GIF image. Manually add Regulars per platform for a dedicated badge and message highlight, plus a separate highlight toggle for VIPs.
- **Customizable Chat Lifecycle & Styling**: Configure max visible messages, auto-fade duration, flow direction, layout style (`Cards`, `Compact`, `Minimal`), animation, fonts, colors, opacity, and corner radius.
- **Silence-Aware Chat Chime & Alert Sounds**: Plays a subtle built-in chime (or custom MP3/WAV/OGG file) only when a new chat message arrives after `20+` seconds of silence (configurable), plus independent sound options for alerts.
- **Optional TTS Bot (Off by Default)**: Enable command-based (`!tts`) or automatic Text-to-Speech filtered by platform and user roles (Subscribers, VIPs, Followers, Moderators, Top Donators, etc.), with customizable Windows voice, speed, pitch, cooldowns, and word/link filters.

## Running the App

- **Portable Executable**: Run `dist\StreamChatOverlay-0.1.7.exe` (or double-click `Launch-StreamChatOverlay.bat`).
- **From Source**:
  ```bash
  npm install
  npm start
  ```

## Building the Windows Executable

```bash
npm run build
```

This generates `dist\StreamChatOverlay-0.1.7.exe`.

## Running Tests

```bash
npm test
```
