export const WIDGET_PROVIDERS = [
  { id: "claude", name: "Claude", stripName: "CL" },
  { id: "codex", name: "Codex", stripName: "CO" },
  { id: "antigravity", name: "Antigravity", stripName: "AG" },
  { id: "gemini", name: "Gemini", stripName: "GE" },
  { id: "grok", name: "Grok", stripName: "GR" },
  { id: "grok_bot", name: "Grok Bot", stripName: "GB" },
];

export function compactProviderName(provider, strip) {
  return strip ? provider.stripName : provider.name;
}

// The snapshot still carries results for hidden providers (their schedule and
// cached rows survive a hide), so the companion filters by preference itself.
export function visibleProviders(providers, results, hiddenProviders = []) {
  return providers.filter(
    ({ id }) =>
      !hiddenProviders.includes(id) && results[id] && results[id].status !== "not_configured",
  );
}

export function isSevenDayWindow(window_) {
  return window_.window_seconds === 7 * 24 * 60 * 60 || /^weekly\b/i.test(window_.label);
}

export function isKnownDurationLabel(baseLabel) {
  return /^(session|daily|weekly|monthly)\b/i.test(baseLabel);
}

export function compactDurationLabel(window_) {
  const baseLabel = window_.label.split("·")[0]?.trim() || window_.label;
  const seconds = window_.window_seconds;
  if (seconds === 5 * 60 * 60 || /^session\b/i.test(baseLabel)) return "5h";
  if (seconds === 24 * 60 * 60 || /^daily\b/i.test(baseLabel)) return "1d";
  if (isSevenDayWindow({ ...window_, label: baseLabel })) return "7d";
  if (seconds === 30 * 24 * 60 * 60 || /^monthly\b/i.test(baseLabel)) return "30d";
  return baseLabel.length > 8 ? `${baseLabel.slice(0, 7)}…` : baseLabel;
}

export function compactWindowLabel(window_) {
  const [rawBase, rawScoped] = window_.label.split("·");
  const baseLabel = rawBase?.trim() || window_.label;
  const scopedLabel = rawScoped?.trim();
  if (scopedLabel && isKnownDurationLabel(baseLabel)) return scopedLabel;
  return compactDurationLabel(window_);
}

export function compactStripBarLabel(window_, barPrefix = "") {
  if (barPrefix) {
    return `${barPrefix}${compactDurationLabel(window_)}`;
  }
  const [rawBase, rawScoped] = window_.label.split("·");
  const baseLabel = rawBase?.trim() || window_.label;
  const scopedLabel = rawScoped?.trim();
  if (scopedLabel && isKnownDurationLabel(baseLabel)) {
    return scopedLabel;
  }
  return compactDurationLabel(window_);
}

export function compactResetTimeLabel(resetsAt, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (typeof resetsAt !== "number" || !Number.isFinite(resetsAt) || resetsAt <= 0) return null;
  const remaining = resetsAt - nowSeconds;
  if (remaining <= 0) return "now";
  const days = Math.floor(remaining / 86_400);
  const hours = Math.floor((remaining % 86_400) / 3_600);
  const minutes = Math.floor((remaining % 3_600) / 60);
  if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  if (minutes > 0) return `${minutes}m`;
  return "<1m";
}

export function widgetBarLabel(window_, options = {}) {
  const {
    mode = "period",
    barPrefix = "",
    scope = null,
    strip = false,
    nowSeconds = Math.floor(Date.now() / 1000),
  } = options;
  const resetLabel = mode === "reset" ? compactResetTimeLabel(window_.resets_at, nowSeconds) : null;
  if (strip) {
    if (resetLabel) return barPrefix ? `${barPrefix}${resetLabel}` : resetLabel;
    return compactStripBarLabel(window_, barPrefix);
  }
  if (resetLabel) return scope ? `${scope} · ${resetLabel}` : resetLabel;
  return scope ? `${scope} · ${compactDurationLabel(window_)}` : compactWindowLabel(window_);
}

function sortByWindowDuration(windows) {
  return [...windows].sort((a, b) => {
    const aSec = typeof a.window_seconds === "number" ? a.window_seconds : Number.MAX_SAFE_INTEGER;
    const bSec = typeof b.window_seconds === "number" ? b.window_seconds : Number.MAX_SAFE_INTEGER;
    return aSec - bSec;
  });
}

function antigravityGroups(windows = [], options = {}) {
  if (!windows.length) return [];

  const buckets = new Map();
  for (const window_ of windows) {
    const scope = window_.label.split("·")[1]?.trim() || "";
    if (!buckets.has(scope)) buckets.set(scope, []);
    buckets.get(scope).push(window_);
  }

  const entries = [...buckets.entries()];
  const geminiEntry = entries.find(([scope]) => /gemini/i.test(scope));
  if (!geminiEntry) {
    return [
      {
        id: "antigravity",
        scope: null,
        barScope: null,
        ringCode: "AG",
        barPrefix: "",
        windows: sortByWindowDuration(windows),
      },
    ];
  }

  const otherEntries = entries.filter(([scope]) => scope !== geminiEntry[0]);
  const selected = [geminiEntry];
  if (options.antigravityClaude && otherEntries.length) {
    // Keep Claude+GPT directly after Gemini.
    otherEntries.sort(([a], [b]) => Number(/claude/i.test(b)) - Number(/claude/i.test(a)));
    selected.push(...otherEntries);
  }

  const multiple = selected.length > 1;
  return selected.map(([scope, poolWindows]) => {
    const isGemini = /gemini/i.test(scope);
    const isClaude = /claude/i.test(scope);
    return {
      id: `antigravity:${scope.toLowerCase()}`,
      scope,
      barScope: isGemini ? "Gemini" : isClaude ? "Claude" : scope,
      ringCode: isGemini ? "AG" : isClaude ? "AC" : "A+",
      barPrefix: multiple ? (isGemini ? "G " : isClaude ? "C " : `${scope.slice(0, 1)} `) : "",
      windows: sortByWindowDuration(poolWindows),
    };
  });
}

export function widgetWindowGroups(providerId, windows = [], options = {}) {
  if (providerId === "antigravity") {
    return antigravityGroups(windows, options);
  }
  const selected = widgetWindows(providerId, windows, options);
  if (!selected.length) return [];
  return [
    {
      id: providerId,
      scope: null,
      barScope: null,
      ringCode: null,
      barPrefix: "",
      windows: selected,
    },
  ];
}

// Grok shows its single seven-day pool; Grok Bot already reports one weekly
// pool. Antigravity groups by model pool (Gemini by default; Claude+GPT opt-in),
// sorting shorter windows (5h) before longer ones (7d).
export function widgetWindows(providerId, windows = [], options = {}) {
  if (providerId === "grok") {
    const weekly = windows.filter(isSevenDayWindow);
    return sortByWindowDuration(weekly.length ? weekly.slice(0, 1) : windows);
  }
  if (providerId === "grok_bot") {
    const weekly = windows.filter(isSevenDayWindow);
    return sortByWindowDuration(weekly.length ? weekly.slice(0, 1) : windows.slice(0, 1));
  }
  if (providerId === "antigravity") {
    return antigravityGroups(windows, options).flatMap((group) => group.windows);
  }
  return sortByWindowDuration(windows);
}

export function quotaTone(percent, severity) {
  if (severity === "critical" || severity === "severe" || percent >= 100) return "critical";
  if (severity === "warning") return "warning";
  if (severity === "normal") return percent >= 90 ? "low" : "ok";
  if (percent >= 76) return "low";
  if (percent >= 51) return "warning";
  return "ok";
}

export function displayedPercent(usedPercent, mode = "used") {
  const used = Math.min(100, Math.max(0, usedPercent));
  return mode === "remaining" ? 100 - used : used;
}

export function usageDisplayLabel(mode = "used") {
  return mode === "remaining" ? "left" : "used";
}
