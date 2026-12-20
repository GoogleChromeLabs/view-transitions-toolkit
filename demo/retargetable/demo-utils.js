/**
 * Copyright 2026 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

const getRetargetableVTMode = () =>
  typeof Element !== "undefined" &&
  typeof Element.prototype.pseudo === "function" &&
  typeof CSSPseudoElement === "function" &&
  "getBoxQuads" in CSSPseudoElement.prototype
    ? "pseudo-element"
    : "fake-element";

// Get a random integer between min and max (inclusive)
export const randomNumber = (min, max) =>
  Math.floor(Math.random() * (max - min + 1) + min);

// Curated muted-editorial HSL colors that complement the monochrome gallery aesthetic
export const randomColor = ({
  saturation = [26, 48],
  lightness = [62, 76],
} = {}) => {
  const h = randomNumber(0, 359);
  const s = randomNumber(saturation[0], saturation[1]);
  const l = randomNumber(lightness[0], lightness[1]);
  return `hsl(${h} ${s}% ${l}%)`;
};

// Return a Fisher-Yates shuffled copy of an array
export const shuffleArray = (array) => {
  const mutatedArray = [...array];
  for (let i = mutatedArray.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [mutatedArray[i], mutatedArray[j]] = [mutatedArray[j], mutatedArray[i]];
  }
  return mutatedArray;
};

// Format a DOMRect cleanly for JSON debug output
export const formatRect = (rect) => {
  if (!rect) return null;
  return {
    left: Math.round(rect.left * 100) / 100,
    top: Math.round(rect.top * 100) / 100,
    width: Math.round(rect.width * 100) / 100,
    height: Math.round(rect.height * 100) / 100,
  };
};

// Return 4 when "Slow down time" is checked (1/4× speed), otherwise 1
export const getTimeScale = (selector = "#slow-time") =>
  document.querySelector(selector)?.checked ? 4 : 1;

const CONTROLS_STORAGE_KEY = "vtt-retargetable:controls";
const PERSISTED_CONTROL_IDS = ["use-retargetable", "slow-time", "show-debug"];

const readPersistedControls = () => {
  for (const storage of ["localStorage", "sessionStorage"]) {
    try {
      const raw = window[storage].getItem(CONTROLS_STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      // Fall back to next storage backend
    }
  }
  return {};
};

const writePersistedControl = (id, checked) => {
  const state = readPersistedControls();
  state[id] = Boolean(checked);
  const serialized = JSON.stringify(state);
  for (const storage of ["localStorage", "sessionStorage"]) {
    try {
      window[storage].setItem(CONTROLS_STORAGE_KEY, serialized);
      return;
    } catch {
      // Fall back to next storage backend
    }
  }
};

// Persist and restore the demo control checkboxes across demo pages
export const initPersistedControls = (ids = PERSISTED_CONTROL_IDS) => {
  const applySavedState = () => {
    const saved = readPersistedControls();
    for (const id of ids) {
      if (!Object.hasOwn(saved, id) || typeof saved[id] !== "boolean") continue;
      const $input = document.getElementById(id);
      if ($input instanceof HTMLInputElement && $input.type === "checkbox") {
        $input.checked = saved[id];
      }
    }
  };

  applySavedState();

  for (const id of ids) {
    const $input = document.getElementById(id);
    if ($input instanceof HTMLInputElement && $input.type === "checkbox") {
      $input.addEventListener("change", () => {
        writePersistedControl(id, $input.checked);
      });
    }
  }

  // Keep checkboxes in sync across bfcache restores (Back/Forward) and other tabs
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) applySavedState();
  });
  window.addEventListener("storage", (e) => {
    if (e.key === CONTROLS_STORAGE_KEY) applySavedState();
  });
};

// Populate the runtime engine mode badge (pseudo-element vs fake-element fallback)
export const initEngineBadge = (selector = "#engine-badge") => {
  const mode = getRetargetableVTMode();
  document.documentElement.dataset.vtMode = mode;

  const $badge = document.querySelector(selector);
  if (!$badge) return;

  $badge.dataset.mode = mode;

  const $icon = $badge.querySelector(".engine-badge-icon");
  const $text = $badge.querySelector(".engine-badge-text");

  if (mode === "pseudo-element") {
    if ($icon) $icon.textContent = "✦";
    if ($text) $text.textContent = "CSSPseudoElement.getBoxQuads()";
  } else {
    if ($icon) $icon.textContent = "◆";
    if ($text) $text.textContent = "Fake-Element Fallback";
  }
};
