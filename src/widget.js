import {
  compactProviderName,
  compactWindowLabel,
  displayedPercent,
  isKnownDurationLabel,
  quotaTone,
  usageDisplayLabel,
  visibleProviders,
  WIDGET_PROVIDERS,
  widgetBarLabel,
  widgetWindowGroups,
} from "./widget-model.js";

const { invoke } = window.__TAURI__.core;
const { emitTo, listen } = window.__TAURI__.event;

const SVG_NS = "http://www.w3.org/2000/svg";

const providersEl = document.getElementById("widget-providers");
const statusEl = document.getElementById("widget-status");
const dragHandleEl = document.getElementById("widget-drag-handle");
const widgetEl = document.querySelector(".widget");
const stripStyleEl = document.getElementById("strip-style");
const openDashboardEl = document.getElementById("open-dashboard");
const taskbarOverlayEl = document.getElementById("taskbar-overlay");
const lockWidgetEl = document.getElementById("lock-widget");
const hideWidgetEl = document.getElementById("hide-widget");

let snapshot = { results: {}, backoffUntil: {}, updatedAt: null };
let preferences = {
  visible: false,
  locked: false,
  strip: false,
  taskbar_overlay: false,
  hidden_providers: [],
  usage_display: "remaining",
  strip_style: "bars",
  bar_label_mode: "period",
  antigravity_claude: false,
};
let resizeFrame = null;

const nowSec = () => Math.floor(Date.now() / 1000);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    node.setAttribute(key, String(value));
  }
  return node;
}

function duration(seconds) {
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);
  if (days) return `${days}d ${hours}h`;
  if (hours) return `${hours}h ${minutes}m`;
  if (minutes) return `${minutes}m`;
  return `${Math.max(0, seconds)}s`;
}

function age(timestampMs) {
  if (!timestampMs) return "Waiting for data";
  const seconds = Math.max(0, Math.floor((Date.now() - timestampMs) / 1_000));
  if (seconds < 60) return "Updated just now";
  return `Updated ${duration(seconds)} ago`;
}

function staleDetails(providerId, quota) {
  if (!quota?.stale) return null;
  const details = ["Cached data"];
  if (quota.stale.observed_at) {
    details[0] = `Cached · ${duration(Math.max(0, nowSec() - quota.stale.observed_at))} old`;
  }
  if (quota.stale.reason) details.push(quota.stale.reason);
  const waitMs = (snapshot.backoffUntil[providerId] ?? 0) - Date.now();
  if (waitMs > 0) details.push(`Retrying in ${duration(Math.ceil(waitMs / 1_000))}`);
  return details.join(" · ");
}

function windowTooltip(window_) {
  const percent = displayedPercent(window_.percent, preferences.usage_display);
  const displayLabel = usageDisplayLabel(preferences.usage_display);
  const reset = window_.resets_at
    ? window_.resets_at > nowSec()
      ? ` · Resets in ${duration(window_.resets_at - nowSec())}`
      : " · Resetting now"
    : "";
  return `${window_.label}: ${Math.round(percent)}% ${displayLabel}${reset}`;
}

function renderMetric(window_, labelOverride) {
  const tone = quotaTone(window_.percent, window_.severity);
  const percent = displayedPercent(window_.percent, preferences.usage_display);
  const clamped = Math.max(0, Math.min(100, percent));
  const rounded = Math.round(clamped);
  const isOut = tone === "critical" && Math.round(window_.percent) >= 100;

  const metric = el("div", `metric-bar ${tone}${isOut ? " is-out" : ""}`);
  metric.title = windowTooltip(window_);

  const fill = el("div", "metric-bar-fill");
  fill.style.width = `${clamped}%`;

  const content = el("div", "metric-bar-content");
  const period = labelOverride ?? compactWindowLabel(window_);
  if (period) {
    content.append(el("span", "metric-bar-period", period));
  }
  content.append(el("span", "metric-bar-pct", `${rounded}%`));

  metric.append(fill, content);
  return metric;
}

function appendRingLayer(svg, radius, strokeWidth, window_) {
  const circumference = 2 * Math.PI * radius;
  const percent = displayedPercent(window_.percent, preferences.usage_display);
  const clamped = Math.max(0, Math.min(100, percent));
  const tone = quotaTone(window_.percent, window_.severity);
  const isOut = tone === "critical" && Math.round(window_.percent) >= 100;

  svg.append(
    svgEl("circle", {
      class: `ring-track${isOut ? " is-out" : ""}`,
      cx: 15,
      cy: 15,
      r: radius,
      "stroke-width": strokeWidth,
    }),
  );

  if (clamped > 0) {
    svg.append(
      svgEl("circle", {
        class: `ring-arc ${tone}`,
        cx: 15,
        cy: 15,
        r: radius,
        "stroke-width": strokeWidth,
        "stroke-dasharray": circumference.toFixed(2),
        "stroke-dashoffset": (circumference * (1 - clamped / 100)).toFixed(2),
        transform: "rotate(-90 15 15)",
      }),
    );
  }
}

function buildRingBadge(code, windows, tooltipLines, trackClass = "") {
  const badge = el("div", "ring-badge");
  badge.title = tooltipLines.join("\n");
  const svg = svgEl("svg", {
    class: "ring-svg",
    viewBox: "0 0 30 30",
    "aria-hidden": "true",
  });

  if (!windows.length) {
    svg.append(
      svgEl("circle", {
        class: `ring-track${trackClass ? ` ${trackClass}` : ""}`,
        cx: 15,
        cy: 15,
        r: 11.5,
        "stroke-width": 3,
      }),
    );
  } else if (windows.length === 1) {
    appendRingLayer(svg, 11.5, 3.2, windows[0]);
  } else {
    appendRingLayer(svg, 12.2, 2.6, windows[0]);
    appendRingLayer(svg, 8.4, 2.4, windows[1]);
  }

  badge.append(svg, el("span", "ring-label", code));
  return badge;
}

function renderRingProvider(provider, quota) {
  const row = el("section", `widget-provider ring-provider${quota?.stale ? " cached" : ""}`);
  const ringGroup = el("div", "ring-group");

  const defaultCode = compactProviderName(provider, true);
  const header = quota?.plan ? `${provider.name} · ${quota.plan}` : provider.name;
  const stale = staleDetails(provider.id, quota);

  if (!quota) {
    ringGroup.append(
      buildRingBadge(defaultCode, [], [header, stale, "Waiting for data…"].filter(Boolean)),
    );
  } else if (quota.status !== "ok") {
    const quiet = quota.status === "unavailable" || quota.status === "not_configured";
    ringGroup.append(
      buildRingBadge(
        defaultCode,
        [],
        [header, stale, quota.message || quota.status].filter(Boolean),
        quiet ? "" : "ring-problem",
      ),
    );
  } else {
    const groups = widgetWindowGroups(provider.id, quota.windows, {
      antigravityClaude: preferences.antigravity_claude,
    });
    if (!groups.length) {
      ringGroup.append(
        buildRingBadge(
          defaultCode,
          [],
          [header, stale, `${provider.name} does not report a quota.`].filter(Boolean),
        ),
      );
    } else {
      for (const group of groups) {
        const groupHeader = group.scope ? `${provider.name} · ${group.scope}` : header;
        for (let i = 0; i < group.windows.length; i += 2) {
          const chunk = group.windows.slice(i, i + 2);
          let code = group.ringCode;
          if (!code) {
            const [rawBase, rawScoped] = chunk[0].label.split("·");
            const baseLabel = rawBase?.trim() || chunk[0].label;
            const scopedLabel = rawScoped?.trim();
            if (scopedLabel && isKnownDurationLabel(baseLabel)) {
              code = scopedLabel.slice(0, 2).toUpperCase();
            } else {
              code = defaultCode;
            }
          }
          const lines = [groupHeader, stale, ...chunk.map(windowTooltip)].filter(Boolean);
          ringGroup.append(buildRingBadge(code, chunk, lines));
        }
      }
    }
  }

  row.append(ringGroup);
  return row;
}

function renderProvider(provider, quota) {
  if (preferences.strip && (preferences.strip_style || "bars") === "rings") {
    return renderRingProvider(provider, quota);
  }

  const row = el("section", `widget-provider${quota?.stale ? " cached" : ""}`);
  const identity = el("div", "provider-identity");
  const name = el("span", "provider-name", compactProviderName(provider, preferences.strip));
  name.title = quota?.plan ? `${provider.name} · ${quota.plan}` : provider.name;
  identity.append(name);

  const stale = staleDetails(provider.id, quota);
  if (stale) {
    const cached = el("span", "cached-label", "cached");
    cached.title = stale;
    identity.append(cached);
    row.title = stale;
  }
  row.append(identity);

  const metrics = el("div", "widget-metrics");
  if (!quota) {
    metrics.append(el("span", "provider-state", "…"));
  } else if (quota.status !== "ok") {
    const quiet = quota.status === "unavailable" || quota.status === "not_configured";
    const state = el("span", `provider-state${quiet ? "" : " problem"}`, quiet ? "—" : "!");
    if (quota.message) state.title = quota.message;
    metrics.append(state);
  } else {
    const groups = widgetWindowGroups(provider.id, quota.windows, {
      antigravityClaude: preferences.antigravity_claude,
    });
    if (!groups.length) {
      const missing = el("div", "metric-bar unavailable");
      missing.title = `${provider.name} does not report a 7-day quota.`;
      const content = el("div", "metric-bar-content");
      content.append(el("span", "metric-bar-period", "7d"), el("span", "metric-bar-pct", "—"));
      missing.append(content);
      metrics.append(missing);
    } else if (preferences.strip) {
      const labelMode = preferences.bar_label_mode || "period";
      const now = nowSec();
      if (groups.length === 1 && groups[0].windows.length === 1) {
        const win = groups[0].windows[0];
        metrics.classList.add("single");
        metrics.append(
          renderMetric(
            win,
            widgetBarLabel(win, {
              mode: labelMode,
              barPrefix: groups[0].barPrefix,
              strip: true,
              nowSeconds: now,
            }),
          ),
        );
      } else {
        metrics.classList.add("stacked");
        for (const group of groups) {
          for (let i = 0; i < group.windows.length; i += 2) {
            const stack = el("div", "metric-stack");
            const first = group.windows[i];
            stack.append(
              renderMetric(
                first,
                widgetBarLabel(first, {
                  mode: labelMode,
                  barPrefix: group.barPrefix,
                  strip: true,
                  nowSeconds: now,
                }),
              ),
            );
            if (group.windows[i + 1]) {
              const second = group.windows[i + 1];
              stack.append(
                renderMetric(
                  second,
                  widgetBarLabel(second, {
                    mode: labelMode,
                    barPrefix: group.barPrefix,
                    strip: true,
                    nowSeconds: now,
                  }),
                ),
              );
            }
            metrics.append(stack);
          }
        }
      }
    } else {
      const labelMode = preferences.bar_label_mode || "period";
      const now = nowSec();
      const grouped = groups.length > 1;
      if (grouped) metrics.classList.add("grouped");
      for (const group of groups) {
        const target = grouped ? el("div", "widget-metric-group") : metrics;
        for (const win of group.windows) {
          const label = widgetBarLabel(win, {
            mode: labelMode,
            scope: group.barScope ?? group.scope,
            strip: false,
            nowSeconds: now,
          });
          target.append(renderMetric(win, label));
        }
        if (grouped) metrics.append(target);
      }
    }
  }
  row.append(metrics);
  return row;
}

function scheduleResize() {
  if (resizeFrame !== null) cancelAnimationFrame(resizeFrame);
  resizeFrame = requestAnimationFrame(() => {
    resizeFrame = null;
    const width = preferences.strip ? stripContentWidth() : widgetContentWidth();
    const bodyVertical = verticalExtras(document.body);
    const measuredHeight = Math.ceil(widgetEl.getBoundingClientRect().height + bodyVertical);
    const height = preferences.strip ? Math.max(40, measuredHeight) : measuredHeight;
    const devicePixelRatio = window.devicePixelRatio || 1;
    void invoke("resize_widget", { width, height, devicePixelRatio }).catch(() => {});
  });
}

function number(value) {
  return Number.parseFloat(value) || 0;
}

function horizontalExtras(node) {
  const style = getComputedStyle(node);
  return (
    number(style.paddingLeft) +
    number(style.paddingRight) +
    number(style.borderLeftWidth) +
    number(style.borderRightWidth)
  );
}

function verticalExtras(node) {
  const style = getComputedStyle(node);
  return (
    number(style.paddingTop) +
    number(style.paddingBottom) +
    number(style.borderTopWidth) +
    number(style.borderBottomWidth)
  );
}

function visibleChildrenWidth(node) {
  const children = [...node.children].filter(
    (child) => getComputedStyle(child).display !== "none",
  );
  const style = getComputedStyle(node);
  const gap = number(style.columnGap || style.gap);
  return children.reduce((total, child) => {
    const childStyle = getComputedStyle(child);
    return (
      total +
      Math.max(child.scrollWidth, child.getBoundingClientRect().width) +
      number(childStyle.marginLeft) +
      number(childStyle.marginRight)
    );
  }, Math.max(0, children.length - 1) * gap);
}

function metricBarNaturalWidth(bar) {
  const content = bar.querySelector(".metric-bar-content");
  if (!content) return Math.max(bar.scrollWidth, Math.ceil(bar.getBoundingClientRect().width));
  const style = getComputedStyle(content);
  const gap = number(style.columnGap || style.gap);
  const children = [...content.children].filter(
    (child) => getComputedStyle(child).display !== "none",
  );
  const textWidth = children.reduce(
    (total, child) => total + Math.ceil(child.scrollWidth),
    Math.max(0, children.length - 1) * gap,
  );
  return Math.ceil(horizontalExtras(content) + textWidth + 2);
}

function metricsWidth(metrics) {
  const metricsStyle = getComputedStyle(metrics);
  const metricsNodes = [...metrics.children];
  if (metricsStyle.flexDirection === "column") {
    const bars = metrics.querySelectorAll(".metric-bar");
    if (bars.length) {
      return [...bars].reduce(
        (max, bar) => Math.max(max, Math.max(metricBarNaturalWidth(bar), 140)),
        0,
      );
    }
    return metricsNodes.reduce(
      (max, node) =>
        Math.max(max, Math.max(node.scrollWidth, Math.ceil(node.getBoundingClientRect().width))),
      0,
    );
  }
  const gap = number(metricsStyle.columnGap || metricsStyle.gap);
  return metricsNodes.reduce(
    (total, node) =>
      total + Math.max(node.scrollWidth, Math.ceil(node.getBoundingClientRect().width)),
    Math.max(0, metricsNodes.length - 1) * gap,
  );
}

function widgetContentWidth() {
  const headWidth = horizontalExtras(dragHandleEl) + visibleChildrenWidth(dragHandleEl);
  const rowWidths = [...providersEl.querySelectorAll(".widget-provider")].map((row) => {
    const style = getComputedStyle(row);
    const identityColumn = number(style.gridTemplateColumns.split(" ")[0]);
    return (
      horizontalExtras(row) +
      identityColumn +
      number(style.columnGap) +
      metricsWidth(row.querySelector(".widget-metrics"))
    );
  });
  const contentWidth = Math.max(headWidth, ...rowWidths, 224);
  return Math.ceil(contentWidth + horizontalExtras(widgetEl) + horizontalExtras(document.body));
}

function stripContentWidth() {
  const providerWidth = [...providersEl.querySelectorAll(".widget-provider")].reduce(
    (total, row) => {
      if (row.classList.contains("ring-provider")) {
        return total + Math.max(row.scrollWidth, Math.ceil(row.getBoundingClientRect().width));
      }
      const style = getComputedStyle(row);
      return (
        total +
        horizontalExtras(row) +
        visibleChildrenWidth(row.querySelector(".provider-identity")) +
        number(style.columnGap) +
        metricsWidth(row.querySelector(".widget-metrics"))
      );
    },
    0,
  );
  const controlsWidth = horizontalExtras(dragHandleEl) + visibleChildrenWidth(dragHandleEl);
  return Math.ceil(
    providerWidth +
      controlsWidth +
      horizontalExtras(widgetEl) +
      horizontalExtras(document.body),
  );
}

function render() {
  const configured = visibleProviders(
    WIDGET_PROVIDERS,
    snapshot.results,
    preferences.hidden_providers,
  );
  const allHidden = WIDGET_PROVIDERS.every(({ id }) => preferences.hidden_providers.includes(id));
  providersEl.replaceChildren(
    ...(configured.length
      ? configured.map((provider) => renderProvider(provider, snapshot.results[provider.id]))
      : [el("p", "widget-empty", allHidden ? "All providers hidden" : "No providers detected")]),
  );
  statusEl.textContent = age(snapshot.updatedAt);
  scheduleResize();
}

function applyPreferences(next) {
  preferences = { ...preferences, ...next };
  const stripStyle = preferences.strip_style || "bars";
  document.documentElement.dataset.locked = preferences.locked.toString();
  document.documentElement.dataset.mode = preferences.strip ? "strip" : "widget";
  document.documentElement.dataset.taskbarOverlay = preferences.taskbar_overlay.toString();
  document.documentElement.dataset.stripStyle = stripStyle;
  document.documentElement.dataset.barLabels = preferences.bar_label_mode || "period";
  widgetEl.setAttribute(
    "aria-label",
    preferences.strip ? "AI quota strip" : "AI quota widget",
  );
  if (stripStyleEl) {
    const nextLabel =
      stripStyle === "rings" ? "Switch strip to stacked bars" : "Switch strip to concentric rings";
    stripStyleEl.title = nextLabel;
    stripStyleEl.setAttribute("aria-label", nextLabel);
    stripStyleEl.setAttribute("aria-pressed", (stripStyle === "rings").toString());
  }
  lockWidgetEl.title = preferences.locked ? "Unlock widget position" : "Lock widget position";
  lockWidgetEl.setAttribute(
    "aria-label",
    preferences.locked ? "Unlock widget position" : "Lock widget position",
  );
  taskbarOverlayEl.title = preferences.taskbar_overlay
    ? "Stop keeping the strip above the taskbar"
    : "Keep strip above the taskbar";
  taskbarOverlayEl.setAttribute("aria-label", taskbarOverlayEl.title);
  taskbarOverlayEl.setAttribute("aria-pressed", preferences.taskbar_overlay.toString());
  hideWidgetEl.title = preferences.strip ? "Hide strip" : "Hide widget";
  hideWidgetEl.setAttribute("aria-label", hideWidgetEl.title);
  render();
}

widgetEl.addEventListener("pointerdown", (event) => {
  if (
    event.button !== 0 ||
    (!preferences.strip && preferences.locked) ||
    (!preferences.strip && !event.target.closest(".widget-head")) ||
    event.target.closest("button")
  )
    return;
  event.preventDefault();
  void invoke("start_widget_drag").catch(() => {});
});

widgetEl.addEventListener("dblclick", (event) => {
  if (event.target.closest("button")) return;
  // Strip uses its explicit dashboard button. Treating a quick drag/click as a
  // double-click could otherwise switch modes and make the strip appear to
  // vanish. Widget keeps the convenient header shortcut.
  if (preferences.strip || !event.target.closest(".widget-head")) return;
  void invoke("open_dashboard");
});

if (stripStyleEl) {
  stripStyleEl.addEventListener("click", () => {
    const nextStyle = (preferences.strip_style || "bars") === "rings" ? "bars" : "rings";
    void invoke("set_strip_style", { style: nextStyle })
      .then(applyPreferences)
      .catch((error) => {
        stripStyleEl.title = `Could not change strip style: ${error}`;
      });
  });
}

openDashboardEl.addEventListener("click", () => void invoke("open_dashboard"));
hideWidgetEl.addEventListener("click", () => void invoke("hide_companion"));
lockWidgetEl.addEventListener("click", () => {
  void invoke("set_widget_locked", { locked: !preferences.locked });
});

taskbarOverlayEl.addEventListener("click", () => {
  void invoke("set_taskbar_overlay", { enabled: !preferences.taskbar_overlay })
    .then(applyPreferences)
    .catch((error) => {
      taskbarOverlayEl.title = `Could not change taskbar overlay: ${error}`;
    });
});

await listen("quota-snapshot", ({ payload }) => {
  snapshot = payload;
  if (payload.theme) document.documentElement.dataset.theme = payload.theme;
  render();
});
await listen("widget-theme-changed", ({ payload }) => {
  document.documentElement.dataset.theme = payload;
});
await listen("widget-preferences-changed", ({ payload }) => applyPreferences(payload));

function watchDevicePixelRatio() {
  const dpr = window.devicePixelRatio || 1;
  matchMedia(`(resolution: ${dpr}dppx)`).addEventListener(
    "change",
    () => {
      scheduleResize();
      watchDevicePixelRatio();
    },
    { once: true },
  );
}

watchDevicePixelRatio();

applyPreferences(await invoke("widget_preferences").catch(() => preferences));
render();
await emitTo("main", "widget-ready").catch(() => {});
setInterval(() => {
  statusEl.textContent = age(snapshot.updatedAt);
  if (Object.keys(snapshot.results).length) render();
}, 30_000);
