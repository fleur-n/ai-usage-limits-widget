# Changelog

All notable changes to this project are documented here.

---

## v0.4.3 - 2026-12-29

- **Antigravity Hub HTTP Support (v2.42.0+ Fix)**: Fixed Antigravity quota detection for Antigravity App `2.42.0+`, where `hub_*.json` sets `httpsPort: 0` and serves Connect RPC over loopback HTTP (`httpPort`). Discovery now prefers `httpsPort` when active and falls back to `http://127.0.0.1:<httpPort>` (with loopback HTTP fallback for IDE servers as well).
- **Quiet In-App Update Checker & Installer**: Added an unobtrusive **Check for updates** control in the dashboard footer (with a silent background check on startup and once per 24 hours, no popups). When a newer GitHub Release is available, it switches to **Update to vX.Y.Z** to download and launch the NSIS installer (or open the release page for portable builds).
- **Repository Link Fix**: Updated the dashboard footer `GitHub Repo` link and Cargo package metadata to point to `fleur-n/ai-usage-limits-widget`.

---

## v0.4.2 - 2026-12-03

- **Light Mode Widget Readability (Tinted + Dark Ink)**: Replaced low-contrast white text on light tracks with soft pastel status fills (`#6ee7b7`, `#fcd34d`, `#fdba74`, `#fda4af`), subtle inset borders, and crisp dark slate (`#0f172a`) text across both filled and unfilled regions (plus high-contrast `0%` out styling).
- **Unified Dashboard & Widget Theme**: Updated the main dashboard/config window (`src/styles.css`) in both Light and Dark themes to match the widget's neutral Windows 11 surfaces (`#f3f3f3` / `#1c1c1c`), slate typography, header surface, and status palette.
- **Widget Bar Labels Setting (Window / Time Left)**: Added a persisted `Widget bar labels` option under **AI sources & display** (`set_bar_label_mode` / `bar_label_mode`) to switch widget & strip bar labels between fixed periods (`5h`, `7d`) and live time left until reset (`4d 20h`, `2h 15m`), falling back to fixed period labels when reset time is unknown.
- **Desktop Widget Card Layout Polish**: Shortened Antigravity Claude+GPT bar labels to `Claude` (keeping `Claude+GPT` in tooltips), grouped multi-pool bar pairs visually, tightened the left provider column (`86px`), and measured unclipped bar content widths so long reset-time labels never truncate.

---

## v0.4.1 - 2026-12-02

- **Windows Text Size & Mixed-DPI Companion Sizing**: Resizes Desktop Widget and Strip using `PhysicalSize` scaled by `window.devicePixelRatio` (with live `dppx` change listener) and measures Strip/Widget heights dynamically so Windows Accessibility Text Size > 100% and mixed-DPI setups no longer clip content.
- **Desktop Widget Width & Header Layout**: Fixed `metricsWidth()` summing vertically stacked bars horizontally in Desktop Widget mode (which had masked clipping for multi-window providers while leaving single-window providers like Codex Plus with zero slack), prevented `QUOTA DECK` title wrapping, raised `MAX_WIDGET_HEIGHT` to `560px`, and used `justify-content: safe center` in Strip mode to avoid left-edge clipping.
- **Claude & Grok Free Companion Fixes**: Fixed `compactWindowLabel()` so Grok Free buckets keep their model/bucket names instead of count fragments, updated Strip Bars (`compactStripBarLabel()`) to show distinct scoped model names for Claude (`Sonnet`, `Opus`) rather than duplicate `7d` labels, and updated Strip Rings to chunk 3+ windows into additional concentric ring badges instead of dropping them.

---

## v0.4.0 - 2026-12-02

Personal fork based on [JoshuaWang2211/ai-quota-deck](https://github.com/JoshuaWang2211/ai-quota-deck) (`v0.3.6`):

- **Antigravity Desktop Hub Discovery**: Merged upstream PR #2 (`muhansms`) to detect `language_server.exe` via `~/.gemini/antigravity/daemon/hub_*.json` alongside legacy IDE server processes.
- **Redesigned Strip & Widget UI**:
  - Added **Style A — Stacked Gauge Bars (`Bars`, default)** displaying `5h` over `7d` horizontal bars with bold tabular percentages and labels inside the bar.
  - Added **Style D1 — Concentric Radial Rings (`Rings`)** as a selectable option in both the Strip controls and dashboard settings (`30x30` SVG rings with provider codes inside).
  - Upgraded dark/light contrast and added 4 urgency tiers based on remaining quota (`50–100%` emerald, `25–49%` amber, `1–24%` coral, `0%` rose-red with an outlined empty track/ring).
- **Antigravity Pool Split**: Displays Antigravity's **Gemini** `5h` and `7d` limits by default (`AG`), with an opt-in **Antigravity Claude+GPT** toggle under **AI sources & display** to display `Claude+GPT` `5h` and `7d` limits beside Gemini (as separate stacked columns or a separate `AC` ring).
- **Remaining-First Default & Taskbar Blending**: Changed default quota display to **Remaining** (`100% -> 0%`, while preserving the **Used** `0% -> 100%` option for both fill and text) and refined the docked Strip styling to blend cleanly into the Windows 11 taskbar.

---

## v0.3.6 - 2026-09-17

- Fixed v0.3.5's local expiry check blocking usage requests indefinitely and showing an unwarranted CLI re-login prompt. CLI `expiresAt` metadata no longer determines authentication validity; actual authentication failures still ask for sign-in.
- Added regressions for zero/past/missing expiry metadata and a zero-usage session without a reset deadline. Existing rate-limit cooldowns remain intact.

---

## v0.3.5 - 2026-09-16

- Detect expired/zero-expiry or empty Claude Code CLI credentials locally, even during HTTP cooldowns, and show an actionable terminal → `claude` → `/login` instruction. Claude Desktop sign-in is not proof of CLI authentication.
- Authentication failures now request sign-in instead of hiding behind cached usage. Repeated 429 responses suggest checking CLI login without claiming every rate limit means expired authentication.
- Changed CLI credentials release the frontend's old retry schedule; the backend remains responsible for HTTP rate limits. No credentials are modified by the new local check.

---

## v0.3.4 - 2026-09-16

- Added bounded Claude usage diagnostics for actual HTTP responses and rate-limit backoff decisions, including parsed Retry-After values and allowlisted error types. Successful HTTP responses are recorded too; raw bodies, tokens, account data, and arbitrary headers are never saved.
- Diagnostics retain the latest 64 events in `provider-cache/claude-diagnostics.json`. Polling and cooldown behavior are unchanged.

---

## v0.3.3 - 2026-09-07

- Added a persisted **Used / Remaining** quota display preference. Dashboard, Widget, and Strip now switch together, with Remaining calculated as `100% − used` to match ChatGPT Desktop's presentation.
- Kept provider data, pace detection, and warning colors based on consumed quota so changing the display direction cannot invert urgency or alter cached readings.
- Renamed the polished source picker to **AI sources & display** and added an accessible segmented choice without adding another permanent toolbar control.
- Version bumped to 0.3.3 across the app, installer, dashboard footer, and Browser Bridge.

---

## v0.3.2 - 2026-08-29

- Fixed paid Grok accounts being shown as Free when an anonymous browser snapshot coexisted with an expired or unreachable Grok Build credential.
- Made Claude's quota snapshot and persisted rate-limit circuit breaker atomic. Signing out now keeps a recent cached quota visible, then asks for sign-in after that snapshot expires instead of silently hiding Claude.
- Dashboard and companion views now update each provider as soon as it finishes. A slow Claude credential recovery no longer holds back the other cards, and failed checks no longer reset the misleading global “Last updated” age.
- Browser Bridge no longer reloads frozen Gemini or Grok tabs, protecting unsent drafts. Gemini retries immediately when the page supplies a replacement token, and both browser providers still forward live quota when Chrome storage is unavailable.
- Widget and Strip now fall back to Grok's actual Free, Daily, or Monthly windows when no weekly window exists, and use provider-supplied severity consistently with Dashboard.
- Hardened Grok Bot protobuf compatibility when advisory boolean fields are absent while a valid usage percentage is present.
- Moved Codex session-log fallback scanning off the async runtime and memoized it for five minutes. Missing future `rate_limit` objects now become a clean unavailable state rather than a parse error.
- Browser Bridge upgrades stage a complete directory before swapping it into place, Widget drag activity extends past 30 seconds, Antigravity plan labels are scoped to the current IDE session, and NSIS update mode preserves current shortcuts.
- Version bumped to 0.3.2 across the app, installer, dashboard footer, and Browser Bridge.

---

## v0.3.1 - 2026-08-28

- Added Grok Bot as a sixth, independent provider. It displays the weekly allowance reported by the signed-in Grok Bot desktop app, separately from Grok/SuperGrok usage.
- Grok Bot credentials stay under the app's ownership: AI Quota Deck unlocks only the Chromium-encrypted, short-lived access token through Windows DPAPI and never deserializes, decrypts, or uses the refresh token. Expired credentials ask the user to reopen Grok Bot.
- Added a quota-only Grok Bot snapshot for short outages. Cached values are discarded after 24 hours or as soon as their reset passes.
- Added Grok Bot to Dashboard, Widget, Strip (`GB`), and the AI sources picker, with independent polling and error handling.
- Version bumped to 0.3.1 across the app, installer, dashboard footer, and Browser Bridge.

---

## v0.3.0 - 2026-08-27

- Added Google Antigravity as a fifth provider. The deck reads the IDE's local language server (the same source the IDE's own quota panel uses) and shows the weekly and five-hour limits for the Gemini pool and the Claude + GPT pool. Antigravity IDE must be running; while it is closed the last snapshot stays visible as cached for up to 24 hours, after which the card asks you to open the IDE. Nothing is sent to Google and no Google sign-in is read or refreshed.
- Added a polished **AI sources** picker near the top of the dashboard. Color-coded provider identities, connection hints, and accessible switches make it easy to choose what appears in Dashboard, Widget, and Strip. Hidden providers are not polled at all and reappear with their previous data the moment they are re-enabled. Downgrading to an older version discards the hidden list.
- Widget and Strip now show Antigravity's two weekly limits (abbreviated `AG` in Strip) and resize when providers are hidden.
- Preference writes (`widget.json`) are now atomic, so an interrupted write can no longer reset saved positions and view modes.
- Version bumped to 0.3.0 across the app, installer, dashboard footer, and Browser Bridge.

---

## v0.2.3 - 2026-08-16

- Fixed a persistent Claude 429 loop: the deck was cutting Anthropic's observed `Retry-After` from 1,073 seconds to its 15-minute fallback ceiling, then retrying early. Server deadlines are now preserved with a five-second edge buffer; no-header failures back off for 6, 12, 24, 48, then 60 minutes.
- Migrated old 15-minute-capped cooldown files once by keeping a still-future deadline and dropping the inflated failure count. The request gate now lives in its own module and no longer reconstructs a quiet window from fields those builds never wrote.
- Moved Claude single-flight and the six-minute request floor into the Rust backend, persisted the last real attempt, and invalidated an old token's gate when Claude Code rotates its credentials. The dashboard uses `retry_after_seconds` as given.
- Updated the request identity to the current Claude Code CLI headers and User-Agent.
- Increased the post-wake Claude grace period from one to two minutes so Windows networking and Claude clients can settle before the first request.
- Synchronized every visible and package version, including the dashboard footer and Browser Bridge, at v0.2.3.
- Added an optional Taskbar overlay for Strip: it follows the nearest Windows taskbar, stays above ordinary and maximized apps without taking focus, supports secondary taskbars, and yields to auto-hide and true full-screen apps without reserving desktop work area. Overlay alignment does not overwrite the user's saved coordinates; the tray still toggles the saved view rather than HWND visibility.
- Shortened Strip provider titles to CL, CO, GE, and GR so the bar uses less width. Widget and dashboard still use the full names.

---


## v0.2.2 - 2026-08-14

- Added a 10-second timeout to the Codex and Grok network requests. A single stalled provider request could previously freeze the whole refresh cycle indefinitely.
- Hardened the Grok browser parser: a paid-usage response whose fields no longer decode is discarded instead of overwriting a real snapshot with a fabricated 0%. A genuine 0% (fresh account, new period) still lands.
- Made browser-cache writes atomic (write-aside and rename), so concurrent extension pushes and dashboard reads can no longer observe a half-written file — which could also bypass the free-tier/paid-snapshot protection.
- Fixed Grok Build credential selection: a still-usable sign-in is no longer outranked by an expired entry that happens to carry a timestamp.
- Moved Claude's first CLI version scan off the async runtime, and stopped killing a still-running `claude update` mid-replace; a failed automatic token refresh now waits an hour before the updater may run again.
- The dashboard now honors the 429 cooldown reported by the backend directly instead of keeping a duplicate backoff table.

---

## v0.2.1 - 2026-08-11

- Added automatic Claude OAuth recovery: after a rejected access token, the deck runs the official `claude update` command in the background, rereads Claude Code's credential file, and retries once.
- Fixed Widget/Strip positions being overwritten or visually reset by Windows-generated moves, sleep/display wake-up, mixed-DPI monitor checks, or content-driven resizing.
- Reasserted the saved companion position and always-on-top state while monitors settle after wake.
- Removed Strip's accidental double-click mode switch; its dashboard button remains the explicit way to leave Strip view.

---

## v0.2.0 - 2026-08-10

- Replaced Mini mode with three focused views: Dashboard, an always-on-top Widget, and a compact movable Strip.
- Added compact color-coded quota values, separately remembered Widget/Strip positions, Widget movement lock/unlock, and tray controls for both companion views.
- Kept the dashboard as the only provider poller; Widget and Strip receive quota snapshots without adding provider requests.
- Made Claude wake recovery more conservative: checks wait one minute after resume, use a six-minute active polling floor, recover from expired cooldowns through a native background tick, and show cached failure reasons with retry countdowns.

---

## v0.1.2 - 2026-08-10

- Fixed premature and duplicate desktop shortcuts. The installer now creates one **AI Quota Deck** shortcut only when the finish-page option is selected.
- Standardized the installer, install directory, Start menu, and uninstall entry on the **AI Quota Deck** product name.

---

## v0.1.1 - 2026-08-09

- Added installer handling intended to restore a missing **AI Quota Deck** desktop shortcut during reinstalls and updates.

---

## v0.1.0 - 2026-08-09

- Initial Windows release with Claude, Codex, Gemini, and Grok quota cards.
- Added full and Mini modes, light/dark themes, pace indicators, plan badges, reset times, and cached-data status.
- Added Windows tray controls, optional background launch at startup, single-instance handling, and visible launches from shortcuts or the installer.
- Added local Claude Code and Codex Desktop sign-in discovery without token refresh.
- Added Claude idle/lock suspension, persisted rate-limit cooldowns, and cached quota fallback.
- Added browser-first Gemini and Grok collection through the bundled Browser Bridge, including wake/unlock recovery.
- Added Grok Build fallback and protection against anonymous browser data replacing a valid paid snapshot.
- Added guided Browser Bridge setup for Chrome, Comet, Edge, and Brave, with registration support for Vivaldi, Opera, and Chromium.
- Prevented the Browser Bridge's Gemini token relay from colliding with Gemini Usage Monitor in the page's MAIN world.
- Added an NSIS installer and the user-facing **AI Quota Deck** shortcut name.
- Added provider, polling, Native Messaging, and Browser Bridge parser tests.

---
