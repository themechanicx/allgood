# allgood? Desktop

Cross-platform desktop client for allgood? (Windows `.exe`, macOS `.dmg`, Linux `.AppImage`) powered by Electron. It wraps the live web app (`https://allgood-chat.vercel.app/chat`) so UI and feature updates sync automatically, while exposing the native `window.RelayNative` bridge for full mobile parity:

- **System Tray Background Mode**: Closing the window hides allgood? to the OS tray and keeps the Zero-Firebase SSE stream connected to `https://relay-server-dq37.onrender.com/api/push/stream`.
- **Incoming Call Popup & Ringtone**: Always-on-top Answer/Decline popup looping `relay_call_ringtone.wav` with anti-re-ring call deduplication.
- **Desktop Notifications**: Native OS notifications for background messages and missed calls.
- **1-Tap Google Sign-In**: Opens your default system browser and hands back the single-use code via the `allgood://` (and legacy `relay://`) custom protocol.
- **Auto-Launch at Login**: Toggle directly from the system tray context menu.
- **Native Screen Sharing**: Wired via Electron `desktopCapturer` for WebRTC calls.

## Development & Local Run

```powershell
cd desktop
npm install
npm start
```

## Build Installers

### Windows (`.exe` NSIS installer + Portable)

```powershell
cd desktop
$env:CSC_IDENTITY_AUTO_DISCOVERY = "false"
npm run dist:win
```

Output is written to `desktop/dist/`.

### macOS (`.dmg`) & Linux (`.AppImage`)

```bash
cd desktop
npm install
CSC_IDENTITY_AUTO_DISCOVERY=false npm run dist:mac   # on macOS
npm run dist:linux                                    # on Linux
```

Multi-platform artifacts are also built automatically on GitHub Actions (`.github/workflows/desktop-app.yml`).
