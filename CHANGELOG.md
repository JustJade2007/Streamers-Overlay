# Changelog

## [0.1.13] - 2026-12-18
### Added
- **Linux Support & Packaging**: Ported the desktop app to run on Linux with `enable-transparent-visuals`, Linux-compatible click-through lock handling, graceful fallback when a system tray is unavailable, single-click tray support, and XDG config/data directory lookup (`$XDG_CONFIG_HOME` / `$XDG_DATA_HOME`) for Twitch Silly Rewards.
- **Linux Builds & Launcher**: Added `npm run build:linux` (`electron-builder --linux AppImage deb`) producing `StreamChatOverlay.AppImage` and `StreamChatOverlay.deb`, plus `Launch-StreamChatOverlay.sh`.
- **Multi-Platform Release Workflows**: Updated `.github/workflows/release.yml` and `.github/workflows/jade-release-sign.yml` to build and publish Linux (`StreamChatOverlay.AppImage` and `StreamChatOverlay.deb`) alongside the Windows portable EXE.

### Changed
- Guarded Windows-only `JadeUpdater.exe` / PowerShell self-update paths in `src/main/jadeUpdater.js` and `src/main/main.js`; manual update checks on Linux verify Ed25519-signed GitHub releases and open the release page in the browser.
- Renamed the TTS voice label in Settings from `Windows Voice` to `System Voice`.

## [0.1.12] - 2026-12-13
### Added
- **Channel Point Redemptions (Twitch Silly Rewards Companion Integration)**: Added a dedicated **Channel Point Redemptions** tab in Settings that automatically detects whether [Twitch Silly Rewards](https://github.com/JustJade2007/twitchsillyrewards) is running locally (auto-reading `OverlayPort` from `%LOCALAPPDATA%\TwitchSillyRewards\config.json`, or using a manual port override).
- **All-Redemptions Alerts & Configuration**: Polls `http://localhost:<port>/api/redemptions` (with automatic fallback to `/overlay/state` on Twitch Silly Rewards v0.1.9) and displays incoming Channel Point redemptions in the Alerts Overlay window, with per-alert configuration for enable toggle, badge label, accent color, display duration override, reward title / point cost / viewer input visibility, dedicated sound preset or custom audio, poll speed, and test trigger.

## [0.1.11] - 2026-12-10
### Added
- **Just Jade Release Certification & Signing**: Added `jade-project.json` (`stream-chat-overlay`), `.github/workflows/jade-release-sign.yml`, and `scripts/sign-and-wrap.ps1` (`npm run sign`) to sign `StreamChatOverlay.exe` with Ed25519 (`jade-release.json` + `.sig`) and package a verified `dist\standalone\` bundle with `JadeUpdater.exe` (`autoUpdate: true`, `checkMode: preLaunch`, `verifyLocalExe: true`).
- **Automatic Startup Ed25519 Self-Updater**: Added `src/main/jadeUpdater.js` and a dark-themed update progress window (`src/renderer/updater/`) so opening `StreamChatOverlay.exe` checks `JustJade2007/Streamers-Overlay` GitHub Releases on launch, verifies Ed25519 signatures and SHA-256 checksums, swaps and relaunches automatically if a newer signed version is available (or delegates to `JadeUpdater.exe` when wrapped), and keeps any Just Jade Launcher `installed.json` record in sync.
- **In-App Update & Issue Controls**: Added **Check Updates** and **Report Issue** buttons in the Settings sidebar footer and system tray menu.
- Updated `Launch-StreamChatOverlay.bat` to launch `dist\standalone\JadeUpdater.exe` when available, falling back to `dist\StreamChatOverlay.exe` or `npm start`.
- Added Chat Overlay, Alerts Window, and Viewer Count Overlay example screenshots in `README.md` (`docs/examples/`).

## [0.1.10] - 2026-12-10
### Added
- Added `.github/workflows/release.yml` and `scripts/extract-release-notes.js` for automated zero-AI GitHub Releases on pushes and pull request merges to the `release` branch when executable-affecting files (`src/**`, `assets/**`, `package.json`, `package-lock.json`, `jade-project.json`) change (building `StreamChatOverlay.exe`, extracting release notes from `CHANGELOG.md`, and tagging/titling releases with the package version).

### Fixed
- Fixed YouTube live chat polling immediately dropping streams with `HTTP 400 INVALID_ARGUMENT`: scoped `extractLiveChatContinuation` strictly to `liveChatHeaderRenderer` (ignoring page-level comment sort menus) and initialized watch-page streams with `liveChatRenderer.continuations[0]` before switching to the unfiltered `"Live chat"` token on the first `get_live_chat` response.

## [0.1.9] - 2026-12-10
### Fixed
- Hardened overlay unlock visibility on Windows by bringing unlocked overlay windows to the top (`moveTop()`), invalidating/repainting transparent surfaces on unlock, sending settings on both `ready-to-show` and `did-finish-load`, clamping saved bounds to active displays, and strengthening the unlocked frame visibility.

## [0.1.8] - 2026-12-10
### Fixed
- Consolidated portable Windows executable output to a single up-to-date `dist\StreamChatOverlay.exe` so stale versioned `.exe` files are not left behind.
- Added version-aware single-instance handoff so launching a newer version automatically exits any older background tray instance instead of focusing the old version.
- Added a **Quit App** button in the Settings sidebar footer for cleanly exiting the background tray app.

## [0.1.7] - 2026-12-10
### Added
- **Regulars** category allowing manual username entries scoped to one or multiple platforms (`Twitch`, `Kick`, `YouTube`, `TikTok`), granting Regulars a customizable `Regular` badge icon and message highlight in chat (plus TTS `Regulars` role support).
- Independent **VIP Message Highlight** toggle, color picker, and opacity slider separate from Regulars highlights.

## [0.1.6] - 2026-12-10
### Fixed
- Fixed YouTube multi-stream discovery on `/streams` to parse YouTube's modern `lockupViewModel` stream cards (in addition to legacy `videoRenderer` and `thumbnailOverlayLiveBadgeRenderer`), ensuring both standard Landscape and Portrait live streams are detected simultaneously.

## [0.1.5] - 2026-12-10
### Added
- Defaultly-off, customizable **TTS Bot** with **Command Mode** (e.g., `!tts` or custom prefix), **Automatic Mode** (speaks messages automatically for selected roles), per-role permissions (`Everyone`, `Followers`, `Subscribers`, `VIPs`, `Moderators`, `Broadcaster`, `Founders`, `Top Donators`, `Verified`), and per-platform filtering.
- Windows speech voice selector, speed/pitch/volume sliders, username format template, per-user & global cooldowns, URL stripping, ignored users, blocked words, and **Test Voice / Skip Current / Clear Queue** controls in Settings and the system tray.

## [0.1.4] - 2026-12-10
### Added
- Transparent, movable, click-through **Viewer Count Overlay** displaying live viewer counts for each connected source (Twitch, Kick, YouTube, TikTok) plus an optional combined total.
- Keyless viewer count polling across all 4 platforms, automatically summing concurrent YouTube live streams (e.g., Landscape + Portrait) into a combined YouTube count.
- **Viewer Count** settings tab and system tray visibility toggle.

## [0.1.3] - 2026-12-10
### Changed
- Reduced YouTube Live Chat latency from ~10s to a 1.0s default (configurable `0.5s`–`5.0s` in **Connections -> YouTube Poll Speed**), switched YouTube chat polling from buffered "Top chat" to unfiltered "Live chat", parallelized stream discovery fetches, and added short retry backoff on transient errors.
- Added Chromium switches (`disable-background-timer-throttling`, `disable-renderer-backgrounding`) so overlays stay responsive even while a full-screen game has focus.

## [0.1.2] - 2026-12-10
### Added
- Simultaneous multi-stream YouTube discovery and live chat polling (checks both `/streams` and `/live`, tracking up to 4 concurrent live streams on a channel such as Landscape + Portrait dual streams and discovering newly started streams automatically).
- Automatic **Portrait Stream** phone icon indicator rendered next to usernames on chat messages and alerts originating from any YouTube stream whose title contains `"Portrait"` (case-insensitive), customizable in **Icons & Badges**.

## [0.1.1] - 2026-12-10
### Fixed
- Eliminated the native white Windows title bar on transparent, frameless Chat and Alerts overlay windows by upgrading Electron to `^38.8.6`, disabling `thickFrame`, `roundedCorners`, `minimizable`, and `maximizable`, forcing `#00000000` transparent background, removing window menus, and removing runtime `setFocusable()` toggles.
- Updated `Launch-StreamChatOverlay.bat` to launch `StreamChatOverlay-0.1.1.exe` (or the latest packaged executable).

## [0.1.0] - 2026-12-10
### Added
- Keyless multi-platform connectors for Twitch (anonymous IRC WebSocket), Kick (channel lookup + Pusher WebSocket), YouTube (Innertube live chat polling), and TikTok (`tiktok-live-connector`).
- Transparent, always-on-top, click-through **Chat Overlay** window with unlocked drag/resize chrome and global hotkey (`Ctrl+Shift+L`).
- Dedicated transparent, always-on-top, click-through **Alerts Overlay** window for followers, subscribers, gifted subs, donations/bits/gifts/Super Chats, and raids/hosts.
- Customizable platform icons and role/status badges (`Broadcaster`, `Mod`, `VIP`, `Sub`, `Founder`, `Top Donator`, `Verified`) with custom color and image upload support.
- Silence-aware chat chime (default 20+ seconds threshold) and alert sound effects with built-in Web Audio presets and custom audio file upload.
- Settings Control Panel, system tray controls, session Top Donator leaderboard, unit test suite, `Launch-StreamChatOverlay.bat`, and Windows portable `.exe` build.
