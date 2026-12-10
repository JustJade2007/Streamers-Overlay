# Changelog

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
