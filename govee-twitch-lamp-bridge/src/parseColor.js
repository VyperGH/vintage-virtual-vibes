// Turns whatever a viewer typed into a channel points redemption text box
// into an {r, g, b} triple, or null if we can't make sense of it.
// Accepts: hex ("#ff6600", "ff6600", "#f60"), rgb(...) syntax, and CSS
// named colors ("hotpink", "hot pink", "cornflower-blue" — punctuation and
// spacing are ignored).

import { CSS_COLOR_NAMES } from "./colorNames.js";

function clamp255(n) {
  return Math.max(0, Math.min(255, n));
}

function hexToRgb(hex) {
  const full = hex.length === 3
    ? hex.split("").map((c) => c + c).join("")
    : hex;
  return {
    r: parseInt(full.slice(0, 2), 16),
    g: parseInt(full.slice(2, 4), 16),
    b: parseInt(full.slice(4, 6), 16),
  };
}

export function parseColorInput(input) {
  if (typeof input !== "string") return null;
  const text = input.trim().toLowerCase();
  if (!text) return null;

  const hexMatch = text.match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/);
  if (hexMatch) {
    return hexToRgb(hexMatch[1]);
  }

  const rgbMatch = text.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,.*)?\)$/);
  if (rgbMatch) {
    return {
      r: clamp255(Number(rgbMatch[1])),
      g: clamp255(Number(rgbMatch[2])),
      b: clamp255(Number(rgbMatch[3])),
    };
  }

  const normalized = text.replace(/[\s_-]/g, "");
  const named = CSS_COLOR_NAMES[normalized];
  if (named) {
    return hexToRgb(named);
  }

  return null;
}
