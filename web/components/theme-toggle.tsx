"use client";

import { useEffect, useState } from "react";

type Theme = "light" | "dark";

const storageKey = "nptel-seek-theme";
const darkQuery = "(prefers-color-scheme: dark)";

// Runs in <head> before first paint so a saved choice never flashes the other theme.
export const themeScript = `try{var t=localStorage.getItem("${storageKey}");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;

function systemTheme(): Theme {
  return matchMedia(darkQuery).matches ? "dark" : "light";
}

function currentTheme(): Theme {
  const forced = document.documentElement.dataset.theme;
  return forced === "light" || forced === "dark" ? forced : systemTheme();
}

/** Sets the theme. Choosing the device's own scheme drops the override, so the page follows the device again. */
function applyTheme(theme: Theme) {
  const root = document.documentElement;
  const followSystem = theme === systemTheme();
  if (followSystem) delete root.dataset.theme;
  else root.dataset.theme = theme;
  try {
    if (followSystem) localStorage.removeItem(storageKey);
    else localStorage.setItem(storageKey, theme);
  } catch {
    // Storage blocked: the choice still holds for this page view.
  }
}

/**
 * Light/dark switch for the masthead. Which icon shows is decided in CSS from data-theme and
 * the device scheme, so the server render is correct before hydration; state here only keeps
 * the accessible name in step.
 */
export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme | null>(null);

  useEffect(() => {
    setTheme(currentTheme());
    const media = matchMedia(darkQuery);
    const follow = () => setTheme(currentTheme());
    media.addEventListener("change", follow);
    return () => media.removeEventListener("change", follow);
  }, []);

  const next: Theme = theme === "dark" ? "light" : "dark";

  return (
    <button
      type="button"
      className="theme-toggle"
      aria-label={theme ? `Use ${next} theme` : "Switch light or dark theme"}
      title={theme ? `Use ${next} theme` : undefined}
      onClick={() => {
        const target: Theme = currentTheme() === "dark" ? "light" : "dark";
        applyTheme(target);
        setTheme(target);
      }}
    >
      {/* Moon shows on the light page (go dark), sun on the dark page (go light). */}
      <svg className="theme-icon theme-icon-moon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <path d="M16.2 12.4A6.6 6.6 0 0 1 7.6 3.8a6.6 6.6 0 1 0 8.6 8.6Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      </svg>
      <svg className="theme-icon theme-icon-sun" viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <circle cx="10" cy="10" r="3.4" stroke="currentColor" strokeWidth="1.6" />
        <path d="M10 2.2v1.6M10 16.2v1.6M2.2 10h1.6M16.2 10h1.6M4.5 4.5l1.1 1.1M14.4 14.4l1.1 1.1M4.5 15.5l1.1-1.1M14.4 5.6l1.1-1.1" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    </button>
  );
}
