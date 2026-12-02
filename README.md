# AI Usage Limits Widget

A Windows tray app and taskbar widget for tracking subscription usage limits across **Antigravity**, **Gemini**, **Claude Code**, **Codex**, **Grok**, and **Grok Bot**.

> **Personal fork:** Maintained for personal use on a best-effort basis — no guarantees of ongoing support for upstream provider changes.
>
> **Based on:** [JoshuaWang2211/ai-quota-deck](https://github.com/JoshuaWang2211/ai-quota-deck) (MIT License), with Windows Antigravity desktop hub discovery from [PR #2](https://github.com/JoshuaWang2211/ai-quota-deck/pull/2) (`muhansms`) and a redesigned high-contrast Strip and Widget interface.

---

## Screenshots

### Strip — Stacked Gauge Bars (Default)
<p align="center">
  <img src="./assets/strip-bars.png" alt="Strip widget with stacked gauge bars and percentages inside" width="660">
</p>

### Strip — Concentric Radial Rings (Selectable)
<p align="center">
  <img src="./assets/strip-rings.png" alt="Strip widget with concentric radial rings" width="312">
</p>

### Floating Card Widget
<p align="center">
  <img src="./assets/widget-card.png" alt="Floating card widget in dark mode" width="330">
</p>

### Dashboard
<p align="center">
  <img src="./assets/dashboard.png" alt="Main dashboard in dark mode" width="460">
</p>

---

## Key Features

- **High-Contrast Strip & Widget Views**:
  - **Stacked Bars (`Bars`, default)**: Displays `5h` over `7d` horizontal gauge bars with bold tabular percentages and labels inside the bar.
  - **Concentric Rings (`Rings`)**: Compact `30x30` SVG dual/single rings (`5h` outer, `7d` inner) with provider codes centered inside and full reset countdowns on hover. Switch directly from the Strip toolbar or dashboard settings.
  - **4-Tier Urgency Colors**: Emerald (`50–100%` remaining), Amber (`25–49%` remaining), Coral (`1–24%` remaining), and Rose-Red (`0%` remaining, with a highlighted empty border/ring).
- **Antigravity Pool Split**: Shows Antigravity's **Gemini** `5h` and `7d` limits by default (`AG`), with an opt-in **Antigravity Claude+GPT** toggle in **AI sources & display** to show the `Claude+GPT` `5h` and `7d` limits beside Gemini (`G 5h`/`G 7d` + `C 5h`/`C 7d` in Bars mode, or separate `AG` + `AC` rings in Rings mode).
- **Remaining or Used Mode**: Defaults to **Remaining** (`100% -> 0%`) and switches seamlessly to **Used** (`0% -> 100%`) across Dashboard, Widget, and Strip (updating both bar/ring fill and inner percentages).
- **Taskbar-Blended Docked Strip**: Pin the Strip directly onto the Windows 11 taskbar without reserving desktop work area. Removes outer drop shadows, matches taskbar surface tones, dims controls until hovered, and auto-hides for full-screen apps or auto-hidden taskbars.
- **Independent Provider Polling**: Unconfigured or hidden providers are never polled; cached readings stay visible when a desktop client or browser tab is temporarily closed.

---

## Supported Providers

| Provider | Usage Windows | Setup |
|---|---|---|
| **Antigravity** | `5h` & `7d` for Gemini pool (and optional Claude+GPT pool) | Keep Antigravity IDE / desktop app running |
| **Gemini** | `5h` & `7d` | [Browser Bridge setup](#browser-bridge-gemini-and-grok) |
| **Claude** | `5h`, `7d`, and model-specific limits when available | Sign in to Claude Code (`claude`) |
| **Codex** | Monthly (Free) or weekly (Plus) | Sign in to Codex Desktop |
| **Grok** | Weekly and product breakdown; free query limits when applicable | Browser Bridge, or Grok Build fallback |
| **Grok Bot** | Independent weekly allowance | Sign in to the Grok Bot desktop app |

---

## Installation

**Requires Windows 10 or 11 (x64).**

Download from [GitHub Releases](https://github.com/fleur-n/ai-usage-limits-widget/releases/latest):

- **Portable**: `AI-Quota-Deck_<version>_x64-portable.exe` (run directly, no installation required)
- **Installer**: `AI.Quota.Deck_<version>_x64-setup.exe` (NSIS) or `AI.Quota.Deck_<version>_x64_en-US.msi`

1. Launch **AI Quota Deck**.
2. Close the main window to minimize it to the system tray; click the tray icon to reopen.
3. Click **Strip** in the dashboard header (or via the tray menu), then click the **taskbar pin** icon on the Strip and drag it horizontally onto an empty area of your taskbar.

### Provider Notes

- **Antigravity:** Sign in to Antigravity once and keep it open for live updates. The app reads the local language server on `127.0.0.1` (supporting both the desktop hub via `~/.gemini/antigravity/daemon/hub_*.json` and legacy IDE processes). While closed, the last reading stays visible as `cached` for up to 24 hours.
- **Claude:** If Claude Code is not detected, install it, run `claude` once in a terminal, and sign in. The CLI does not need to remain open.
- **Codex:** Sign in to Codex Desktop.
- **Grok Bot:** Sign in to the Grok Bot desktop app once; the app reads its short-lived local token via Windows DPAPI.

---

## Build from Source

Requires **Node.js**, **Rust** (`rustup`), and **Visual Studio 2022 Build Tools** (Desktop development with C++).

```powershell
npm install
node --test tests/*.test.js
cargo test --manifest-path src-tauri/Cargo.toml
npm run tauri build
```

Built outputs are placed under `src-tauri/target/release/`:
- Portable executable: `src-tauri/target/release/ai-quota-deck.exe`
- Installers: `src-tauri/target/release/bundle/nsis/` and `src-tauri/target/release/bundle/msi/`

---

## Browser Bridge (Gemini and Grok)

Gemini and Grok web limits are read from an open browser tab through the bundled **AI Quota Deck Browser Bridge** extension. Skip this section if you only use Antigravity, Claude Code, Codex, or Grok Bot.

- **Gemini** requires the bridge.
- **Grok** prefers the bridge and can fall back to a signed-in Grok Build CLI.
- **Supported Chromium browsers:** Chrome, Edge, Brave, Comet (Vivaldi, Opera, and Chromium are also registered).

### Setup

1. Launch the app once and open **AI sources & display** near the top of the dashboard.
2. Copy or open the staged bridge folder:
   ```text
   %LOCALAPPDATA%\ai-quota-deck\browser-bridge
   ```
3. Open `chrome://extensions` (or `edge://extensions`), enable **Developer mode**, and click **Load unpacked**.
4. Select the `browser-bridge` folder.
5. Click the bridge toolbar icon once to grant Native Messaging permission.
6. Keep a signed-in [Gemini](https://gemini.google.com) or [Grok](https://grok.com) tab open (background tabs work).

After updating the app, restart your browser so it reloads the updated bridge files.

---

## Troubleshooting

- **Gemini or Grok is missing:** Confirm the Browser Bridge is enabled, click its toolbar icon once, and keep a signed-in tab open. Allow up to 3 minutes for the first push.
- **Antigravity asks you to open the IDE:** Live readings require Antigravity to be running; reopen it and wait one refresh cycle.
- **Claude is rate limited / paused while idle:** Polling pauses when Windows is idle for 5 minutes or locked, waits ~2 minutes after resume, and honors server `Retry-After` cooldowns across restarts.
- **Windows SmartScreen warning:** Builds are not code-signed. Download only from this repository's Releases page or build from source.

---

## Privacy

- No telemetry and no external analytics.
- Uses existing local desktop/CLI sign-ins or the local Browser Bridge.
- Antigravity is queried strictly over `127.0.0.1` using the running server's per-launch CSRF token kept in memory only.
- The Browser Bridge can access only `gemini.google.com` and `grok.com`; cookies and page tokens never leave the browser.

---

## Limitations

Provider endpoints are undocumented internal APIs and may change without notice; each provider updates independently so a single failure never blocks the others. Multiple simultaneous browser accounts on the same provider report the most recently active account.

---

## Documentation & License

- [Changelog](./docs/CHANGELOG.md)
- [Architecture notes](./docs/ARCHITECTURE.md)
- Based on [JoshuaWang2211/ai-quota-deck](https://github.com/JoshuaWang2211/ai-quota-deck)
- Licensed under the [MIT License](./LICENSE)
