/* Theme management (dark/light) and accessibility flags on <html> */

import { getSettings, updateSettings } from "./storage.js";

export function resolveEffectiveTheme() {
  const saved = getSettings().theme;
  if (saved === "dark" || saved === "light") return saved;
  return window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches
    ? "light"
    : "dark";
}

export function applyTheme(theme) {
  const resolved = theme === "light" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", resolved);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute("content", resolved === "light" ? "#eef0ff" : "#090b1a");
  }
  return resolved;
}

export function toggleTheme() {
  const current = document.documentElement.getAttribute("data-theme") || resolveEffectiveTheme();
  const next = current === "dark" ? "light" : "dark";
  updateSettings({ theme: next });
  applyTheme(next);
  return next;
}

export function applyAccessibilityFlags() {
  const settings = getSettings();
  document.documentElement.setAttribute("data-colorblind", String(Boolean(settings.colorBlind)));
  document.documentElement.setAttribute(
    "data-reduced-motion",
    String(Boolean(settings.reducedMotion))
  );
}

export function initTheme() {
  applyTheme(resolveEffectiveTheme());
  applyAccessibilityFlags();
}
