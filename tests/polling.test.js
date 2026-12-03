import assert from "node:assert/strict";
import test from "node:test";

import {
  applyClaudeLoginStatus,
  enabledProviders,
  isUserAway,
  missedRefreshCycle,
  providerObservationMs,
  providerRequestFloor,
  providerRetryDelay,
  resumeGraceDeadline,
  settleProviders,
} from "../src/polling.js";
import {
  compactDurationLabel,
  compactProviderName,
  compactResetTimeLabel,
  compactStripBarLabel,
  compactWindowLabel,
  displayedPercent,
  quotaTone,
  usageDisplayLabel,
  visibleProviders,
  WIDGET_PROVIDERS,
  widgetBarLabel,
  widgetWindowGroups,
  widgetWindows,
} from "../src/widget-model.js";

const defaults = [60_000, 120_000, 300_000];
const claude = { pollMs: 360_000 };

test("Claude local login checks preserve cooldown unless credentials change", () => {
  const state = { backoffUntil: 60000, lastAttempt: 200, failures: 3 };
  assert.equal(applyClaudeLoginStatus(state, { generation: 10, issue: null }), null);
  assert.equal(state.backoffUntil, 60000);
  assert.equal(applyClaudeLoginStatus(state, { generation: 10, issue: "Run /login" }), "Run /login");
  assert.equal(state.backoffUntil, 60000);
  applyClaudeLoginStatus(state, { generation: 0, issue: null });
  assert.equal(state.backoffUntil, 60000);
  applyClaudeLoginStatus(state, { generation: 11, issue: null });
  assert.equal(state.backoffUntil, 0);
  assert.equal(state.lastAttempt, 0);
  assert.equal(state.failures, 0);
});

test("Claude pauses at five idle minutes and immediately on lock", () => {
  assert.equal(isUserAway({ idle_seconds: 299, workstation_locked: false }, 300), false);
  assert.equal(isUserAway({ idle_seconds: 300, workstation_locked: false }, 300), true);
  assert.equal(isUserAway({ idle_seconds: 0, workstation_locked: true }, 300), true);
  assert.equal(isUserAway(null, 300), false);
});

test("Claude waits after resume without shortening an existing provider delay", () => {
  assert.equal(resumeGraceDeadline(1_000, 0, 120_000), 121_000);
  assert.equal(resumeGraceDeadline(1_000, 150_000, 120_000), 150_000);
});

test("a timer delayed by sleep is treated as a resume instead of an immediate Claude poll", () => {
  assert.equal(missedRefreshCycle(500_000, 180_000, 180_000), true);
  assert.equal(missedRefreshCycle(359_999, 180_000, 180_000), false);
  assert.equal(missedRefreshCycle(500_000, null, 180_000), false);
});

test("cached Claude rows follow the cooldown the backend reports", () => {
  // Rust owns the 6/12/24/48/60-minute fallback and five-second edge buffer;
  // the frontend preserves the exact remaining cooldown it receives.
  const cooldownStart = { status: "ok", retry_after_seconds: 365 };
  assert.equal(providerRetryDelay(cooldownStart, claude, 0, defaults), 365_000);
  assert.equal(providerRetryDelay(cooldownStart, claude, 3, defaults), 365_000);
  assert.equal(
    providerRetryDelay({ status: "ok", retry_after_seconds: 1078 }, claude, 0, defaults),
    1_078_000,
  );
});

test("a due 429 retry bypasses only the healthy provider cadence", () => {
  assert.equal(providerRequestFloor(claude, false, 20_000), 360_000);
  assert.equal(providerRequestFloor(claude, true, 20_000), 20_000);
});

test("backend Retry-After deadlines pass through without a frontend cap", () => {
  assert.equal(
    providerRetryDelay({ status: "ok", retry_after_seconds: 1078 }, claude, 0, defaults),
    1_078_000,
  );
  assert.equal(
    providerRetryDelay({ status: "error", retry_after_seconds: 3605 }, claude, 0, defaults),
    3_605_000,
  );
});

test("ordinary errors retain the existing provider-local retry schedule", () => {
  assert.equal(providerRetryDelay({ status: "error" }, {}, 0, defaults), 60_000);
  assert.equal(providerRetryDelay({ status: "error" }, {}, 2, defaults), 300_000);
  assert.equal(providerRetryDelay({ status: "ok" }, claude, 0, defaults), null);
  assert.equal(
    providerRetryDelay({ status: "ok", retry_after_seconds: null }, claude, 0, defaults),
    null,
  );
});

test("widget labels quota windows by duration rather than slot", () => {
  assert.equal(compactWindowLabel({ label: "Session (5h)", window_seconds: 18_000 }), "5h");
  assert.equal(compactWindowLabel({ label: "Weekly", window_seconds: 604_800 }), "7d");
  assert.equal(compactWindowLabel({ label: "Monthly", window_seconds: 2_592_000 }), "30d");
  assert.equal(compactWindowLabel({ label: "Weekly · Sonnet", window_seconds: 604_800 }), "Sonnet");
  assert.equal(compactWindowLabel({ label: "Fast · 2 / 2 left", window_seconds: null }), "Fast");
  assert.equal(compactWindowLabel({ label: "Think · 1 / 2 left", window_seconds: null }), "Think");
  assert.equal(
    compactDurationLabel({ label: "Session (5h) · Gemini", window_seconds: 18_000 }),
    "5h",
  );
  assert.equal(compactDurationLabel({ label: "Weekly · Gemini", window_seconds: 604_800 }), "7d");

  assert.equal(compactStripBarLabel({ label: "Session", window_seconds: 18_000 }), "5h");
  assert.equal(compactStripBarLabel({ label: "Weekly", window_seconds: 604_800 }), "7d");
  assert.equal(
    compactStripBarLabel({ label: "Weekly · Sonnet", window_seconds: 604_800 }),
    "Sonnet",
  );
  assert.equal(
    compactStripBarLabel({ label: "Session (5h) · Gemini", window_seconds: 18_000 }, "G "),
    "G 5h",
  );
  assert.equal(
    compactStripBarLabel({ label: "Weekly · Claude+GPT", window_seconds: 604_800 }, "C "),
    "C 7d",
  );
  assert.equal(compactStripBarLabel({ label: "Fast · 2 / 2 left", window_seconds: null }), "Fast");
});

test("widget prefers Grok's seven-day pool and falls back to real windows", () => {
  const windows = [
    { label: "Daily", window_seconds: 86_400 },
    { label: "Weekly", window_seconds: 604_800 },
  ];
  assert.deepEqual(widgetWindows("grok", windows), [windows[1]]);
  assert.deepEqual(widgetWindows("grok_bot", windows), [windows[1]]);
  assert.deepEqual(widgetWindows("gemini", windows), windows);
  const free = [
    { label: "Fast · 2 / 2 left", window_seconds: null },
    { label: "Think · 1 / 2 left", window_seconds: null },
  ];
  assert.deepEqual(widgetWindows("grok", free), free);
  assert.deepEqual(widgetWindows("grok_bot", [windows[0]]), [windows[0]]);
});

test("widget shows Antigravity Gemini 5h+7d by default and splits Claude+GPT into a second group when enabled", () => {
  const windows = [
    { label: "Weekly · Gemini", window_seconds: 604_800 },
    { label: "Session (5h) · Gemini", window_seconds: 18_000 },
    { label: "Weekly · Claude+GPT", window_seconds: 604_800 },
    { label: "Session (5h) · Claude+GPT", window_seconds: 18_000 },
  ];

  const defaultGroups = widgetWindowGroups("antigravity", windows);
  assert.equal(defaultGroups.length, 1);
  assert.equal(defaultGroups[0].ringCode, "AG");
  assert.equal(defaultGroups[0].barPrefix, "");
  assert.deepEqual(defaultGroups[0].windows, [windows[1], windows[0]]);
  assert.deepEqual(widgetWindows("antigravity", windows), [windows[1], windows[0]]);

  const enabledGroups = widgetWindowGroups("antigravity", windows, { antigravityClaude: true });
  assert.equal(enabledGroups.length, 2);
  assert.equal(enabledGroups[0].ringCode, "AG");
  assert.equal(enabledGroups[0].barPrefix, "G ");
  assert.equal(enabledGroups[0].barScope, "Gemini");
  assert.deepEqual(enabledGroups[0].windows, [windows[1], windows[0]]);
  assert.equal(enabledGroups[1].ringCode, "AC");
  assert.equal(enabledGroups[1].barPrefix, "C ");
  assert.equal(enabledGroups[1].barScope, "Claude");
  assert.deepEqual(enabledGroups[1].windows, [windows[3], windows[2]]);
  assert.deepEqual(widgetWindows("antigravity", windows, { antigravityClaude: true }), [
    windows[1],
    windows[0],
    windows[3],
    windows[2],
  ]);

  const claude = [
    { label: "Weekly", window_seconds: 604_800 },
    { label: "Session (5h)", window_seconds: 18_000 },
  ];
  assert.deepEqual(widgetWindows("claude", claude), [claude[1], claude[0]]);
});

test("strip shortens provider titles and widget keeps the full name", () => {
  assert.deepEqual(
    WIDGET_PROVIDERS.map((provider) => compactProviderName(provider, true)),
    ["CL", "CO", "AG", "GE", "GR", "GB"],
  );
  assert.equal(compactProviderName(WIDGET_PROVIDERS[0], false), "Claude");
});

test("widget colors match the 4-tier remaining quota thresholds", () => {
  assert.equal(quotaTone(50), "ok");
  assert.equal(quotaTone(51), "warning");
  assert.equal(quotaTone(75), "warning");
  assert.equal(quotaTone(76), "low");
  assert.equal(quotaTone(99), "low");
  assert.equal(quotaTone(100), "critical");
  assert.equal(quotaTone(80, "normal"), "ok");
  assert.equal(quotaTone(100, "normal"), "critical");
  assert.equal(quotaTone(20, "warning"), "warning");
  assert.equal(quotaTone(20, "severe"), "critical");
});

test("usage display can show consumed or remaining allowance", () => {
  assert.equal(displayedPercent(40, "used"), 40);
  assert.equal(displayedPercent(40, "remaining"), 60);
  assert.equal(displayedPercent(-5, "remaining"), 100);
  assert.equal(displayedPercent(105, "remaining"), 0);
  assert.equal(usageDisplayLabel("used"), "used");
  assert.equal(usageDisplayLabel("remaining"), "left");
});

test("last-updated uses observations, never failed attempt time", () => {
  assert.equal(providerObservationMs({ status: "error", fetched_at: 2_000 }), null);
  assert.equal(providerObservationMs({ status: "action_required", fetched_at: 2_000 }), null);
  assert.equal(providerObservationMs({ status: "ok", fetched_at: 2_000 }), 2_000_000);
  assert.equal(
    providerObservationMs({
      status: "ok",
      fetched_at: 2_000,
      stale: { observed_at: 1_000 },
    }),
    1_000_000,
  );
  assert.equal(
    providerObservationMs({ status: "ok", fetched_at: 2_000, stale: { observed_at: null } }),
    null,
  );
  assert.equal(providerObservationMs({ status: "unavailable", fetched_at: 3_000 }), 3_000_000);
});

test("a fast provider settles before a slow sibling finishes", async () => {
  let releaseSlow;
  const slow = new Promise((resolve) => {
    releaseSlow = resolve;
  });
  const settled = [];
  const all = settleProviders(
    [{ id: "slow" }, { id: "fast" }],
    async ({ id }) => {
      if (id === "slow") await slow;
      return true;
    },
    ({ id }) => settled.push(id),
  );
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(settled, ["fast"]);
  releaseSlow();
  await all;
  assert.deepEqual(settled, ["fast", "slow"]);
});

test("a hidden provider leaves the schedule and unknown ids are ignored", () => {
  const providers = [{ id: "claude" }, { id: "codex" }];
  assert.deepEqual(enabledProviders(providers, ["claude"]), [providers[1]]);
  assert.deepEqual(enabledProviders(providers, []), providers);
  assert.deepEqual(enabledProviders(providers), providers);
  assert.deepEqual(enabledProviders(providers, ["antigravity"]), providers);
});

test("widget hides unticked and unconfigured providers but keeps broken ones", () => {
  const results = {
    claude: { status: "ok" },
    codex: { status: "not_configured" },
    gemini: { status: "error" },
    grok: { status: "unavailable" },
  };
  const ids = (providers) => providers.map(({ id }) => id);
  assert.deepEqual(ids(visibleProviders(WIDGET_PROVIDERS, results, ["claude"])), [
    "gemini",
    "grok",
  ]);
  assert.deepEqual(ids(visibleProviders(WIDGET_PROVIDERS, results)), [
    "claude",
    "gemini",
    "grok",
  ]);
  assert.deepEqual(ids(visibleProviders(WIDGET_PROVIDERS, results, ["antigravity"])), [
    "claude",
    "gemini",
    "grok",
  ]);
  assert.deepEqual(visibleProviders(WIDGET_PROVIDERS, {}, []), []);
});

test("compactResetTimeLabel formats time until reset cleanly", () => {
  const now = 1_000_000;
  assert.equal(compactResetTimeLabel(null, now), null);
  assert.equal(compactResetTimeLabel(undefined, now), null);
  assert.equal(compactResetTimeLabel(0, now), null);
  assert.equal(compactResetTimeLabel(now - 5, now), "now");
  assert.equal(compactResetTimeLabel(now, now), "now");
  assert.equal(compactResetTimeLabel(now + 45, now), "<1m");
  assert.equal(compactResetTimeLabel(now + 12 * 60, now), "12m");
  assert.equal(compactResetTimeLabel(now + 3 * 3600, now), "3h");
  assert.equal(compactResetTimeLabel(now + 3 * 3600 + 25 * 60, now), "3h 25m");
  assert.equal(compactResetTimeLabel(now + 2 * 86_400, now), "2d");
  assert.equal(compactResetTimeLabel(now + 4 * 86_400 + 11 * 3600, now), "4d 11h");
});

test("widgetBarLabel switches between fixed period and reset time with fallback", () => {
  const now = 1_000_000;
  const withReset = { label: "Weekly", window_seconds: 7 * 86_400, resets_at: now + 4 * 86_400 + 11 * 3600 };
  const withoutReset = { label: "Weekly", window_seconds: 7 * 86_400 };
  const scopedWithReset = {
    label: "Session · Gemini",
    window_seconds: 5 * 3600,
    resets_at: now + 2 * 3600 + 15 * 60,
  };
  const scopedWithoutReset = { label: "Session · Gemini", window_seconds: 5 * 3600 };

  assert.equal(widgetBarLabel(withReset, { mode: "period", nowSeconds: now }), "7d");
  assert.equal(widgetBarLabel(withReset, { mode: "reset", nowSeconds: now }), "4d 11h");
  assert.equal(widgetBarLabel(withoutReset, { mode: "reset", nowSeconds: now }), "7d");

  assert.equal(
    widgetBarLabel(scopedWithReset, { mode: "reset", scope: "Gemini", strip: false, nowSeconds: now }),
    "Gemini · 2h 15m",
  );
  assert.equal(
    widgetBarLabel(scopedWithoutReset, { mode: "reset", scope: "Gemini", strip: false, nowSeconds: now }),
    "Gemini · 5h",
  );

  const claudeWithReset = {
    label: "Weekly · Claude+GPT",
    window_seconds: 7 * 86_400,
    resets_at: now + 4 * 86_400 + 20 * 3600,
  };
  const claudeWithoutReset = { label: "Weekly · Claude+GPT", window_seconds: 7 * 86_400 };
  assert.equal(
    widgetBarLabel(claudeWithReset, { mode: "reset", scope: "Claude", strip: false, nowSeconds: now }),
    "Claude · 4d 20h",
  );
  assert.equal(
    widgetBarLabel(claudeWithoutReset, { mode: "reset", scope: "Claude", strip: false, nowSeconds: now }),
    "Claude · 7d",
  );

  assert.equal(
    widgetBarLabel(scopedWithReset, { mode: "reset", barPrefix: "G ", strip: true, nowSeconds: now }),
    "G 2h 15m",
  );
  assert.equal(
    widgetBarLabel(scopedWithoutReset, { mode: "reset", barPrefix: "G ", strip: true, nowSeconds: now }),
    "G 5h",
  );
});
