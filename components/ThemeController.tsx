"use client";

import { useEffect } from "react";
import { shouldUseDark } from "@/lib/theme";

/**
 * Keeps the light/dark theme aligned with the IST clock (light 08:00–21:00).
 * The initial theme is set by a no-flash inline script in the layout; this
 * re-checks on mount, every minute (so it flips live at the 8am/9pm
 * boundaries), and whenever the app returns to the foreground.
 */
export default function ThemeController() {
  useEffect(() => {
    function apply() {
      const dark = shouldUseDark();
      document.documentElement.classList.toggle("dark", dark);
      document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute("content", dark ? "#1b1419" : "#fff5fa");
    }
    apply();
    const timer = setInterval(apply, 60_000);
    document.addEventListener("visibilitychange", apply);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", apply);
    };
  }, []);

  return null;
}
