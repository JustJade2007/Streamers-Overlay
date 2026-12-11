# Security Policy

## Architecture & Credential Handling

- **No API Keys or Secrets Stored**: Stream Chat Overlay connects using public channel identifiers (usernames/handles) only and never asks for or stores OAuth tokens, stream keys, or passwords.
- **Process Isolation**: Electron renderer windows run with `contextIsolation: true` and `nodeIntegration: false`, exposing only a minimal typed IPC bridge in `src/main/preload.js`.
- **XSS Prevention**: Incoming chat usernames, messages, and alert details are rendered strictly via `textContent` and safe DOM nodes rather than raw HTML interpolation; the Chat Overlay CSP allows `https:` image sources only for inline platform emotes while keeping `script-src 'self'` strict.
- **Local Configuration**: User preferences and custom uploaded assets are stored locally in the OS application data directory (`settings.json`) and excluded from version control.

## Reporting a Vulnerability

If you discover a security issue, please report it privately to the repository maintainer with steps to reproduce rather than opening a public issue.
