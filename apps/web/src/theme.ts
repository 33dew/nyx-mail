import { useEffect, useState } from "react";

export type Theme = "light" | "dark";
export type ThemePreference = "system" | Theme;

const KEY = "nyx:theme";
const EVENT = "nyx:theme";

export function themePreference(): ThemePreference {
  try {
    const value = localStorage.getItem(KEY);
    return value === "light" || value === "dark" ? value : "system";
  } catch {
    return "system";
  }
}

export function setThemePreference(value: ThemePreference): void {
  try {
    if (value === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, value);
  } catch {
    return;
  }
  window.dispatchEvent(new Event(EVENT));
}

export function useThemePreference(): ThemePreference {
  const [pref, setPref] = useState(themePreference);
  useEffect(() => {
    const onChange = () => setPref(themePreference());
    window.addEventListener(EVENT, onChange);
    return () => window.removeEventListener(EVENT, onChange);
  }, []);
  return pref;
}

export function useSystemTheme(): Theme {
  const query = "(prefers-color-scheme: dark)";
  const [theme, setTheme] = useState<Theme>(() => (window.matchMedia(query).matches ? "dark" : "light"));
  useEffect(() => {
    const media = window.matchMedia(query);
    const onChange = () => setTheme(media.matches ? "dark" : "light");
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);
  return theme;
}

export function useTheme(): Theme {
  const system = useSystemTheme();
  const pref = useThemePreference();
  const theme = pref === "system" ? system : pref;
  useEffect(() => {
    const color = theme === "dark" ? "#111315" : "#F6F7F9";
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
      m.setAttribute("content", color);
      m.removeAttribute("media");
    });
    document.documentElement.style.colorScheme = theme;
  }, [theme]);
  return theme;
}

export function isDarkTheme(): boolean {
  return Boolean(document.querySelector(".app-root.dark"));
}
