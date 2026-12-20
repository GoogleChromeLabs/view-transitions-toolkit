/**
 * Copyright 2026 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { startRetargetableViewTransition } from "../js/retargetable.js";
import {
  formatRect,
  getTimeScale,
  initEngineBadge,
  initPersistedControls,
  randomColor,
  randomNumber,
} from "./demo-utils.js";

initEngineBadge();
initPersistedControls();

const $box = document.querySelector("#box");
const $debugBoxBefore = document.querySelector(".box--debug#before");
const $debugBoxAfter = document.querySelector(".box--debug#after");
const $dump = document.querySelector("#dump");

const debugBox = ($elem, rect) => {
  if (!rect) return;
  $elem.style.left = `${rect.left}px`;
  $elem.style.top = `${rect.top}px`;
  $elem.style.width = `${rect.width}px`;
  $elem.style.height = `${rect.height}px`;
};

const initialRect = $box.getBoundingClientRect();
debugBox($debugBoxBefore, initialRect);
debugBox($debugBoxAfter, initialRect);

document.addEventListener("click", (e) => {
  if (
    e.target instanceof Element &&
    e.target.closest(".top-bar, .site-footer")
  ) {
    return;
  }

  const newSize = randomNumber(32, 100);
  const newColor = randomColor({ saturation: [30, 56], lightness: [38, 54] });

  const mutateTheDOM = () => {
    $box.style.left = `${e.clientX}px`;
    $box.style.top = `${e.clientY}px`;
    $box.style.width = `${newSize}px`;
    $box.style.height = `${newSize}px`;
    $box.style.backgroundColor = newColor;
  };

  if (
    !document.startViewTransition ||
    !document.querySelector("#use-retargetable").checked
  ) {
    const beforeRect = $box.getBoundingClientRect();
    const beforeColor = getComputedStyle($box).backgroundColor;

    const updateWithDebug = () => {
      const $injectedCss = document.querySelector("#injectedcss");
      if ($injectedCss) $injectedCss.textContent = "";

      mutateTheDOM();

      const afterRect = $box.getBoundingClientRect();
      const afterColor = getComputedStyle($box).backgroundColor;

      debugBox($debugBoxBefore, beforeRect);
      debugBox($debugBoxAfter, afterRect);
      $dump.textContent = JSON.stringify(
        {
          mode: document.startViewTransition
            ? "classic-view-transition"
            : "no-view-transition",
          activeGroupAnimations: document.startViewTransition ? 1 : 0,
          visualBefore: formatRect(beforeRect),
          discreteRect: {
            before: formatRect(beforeRect),
            after: formatRect(afterRect),
          },
          propValues: {
            before: { backgroundColor: beforeColor },
            after: { backgroundColor: afterColor },
          },
        },
        null,
        2,
      );
    };

    if (!document.startViewTransition) {
      updateWithDebug();
    } else {
      document.startViewTransition(updateWithDebug);
    }
    return;
  }

  startRetargetableViewTransition({
    elements: [
      {
        element: $box,
        propsToMonitor: ["background-color"],
      },
    ],
    animation: {
      duration: 400,
      easing: "cubic-bezier(0.3333, 1, 0.6667, 1)", // out(3)
      timeScale: getTimeScale(),
    },
    update: mutateTheDOM,
    onDebug: (entries) => {
      const first = entries[0];
      if (!first) return;
      debugBox(
        $debugBoxBefore,
        first.visualBoxRect.before ?? first.boxRect.before,
      );
      debugBox($debugBoxAfter, first.boxRect.after);
      $dump.textContent = JSON.stringify(
        {
          mode: first.mode,
          activeGroupAnimations: first.activeGroupAnimations,
          visualBefore: formatRect(first.visualBoxRect.before),
          discreteRect: {
            before: formatRect(first.boxRect.before),
            after: formatRect(first.boxRect.after),
          },
          propValues: first.propValues,
        },
        null,
        2,
      );
    },
  });
});
