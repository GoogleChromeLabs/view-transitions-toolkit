/**
 * Copyright 2026 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { startRetargetableViewTransition } from "../js/retargetable.js";
import {
  getTimeScale,
  initEngineBadge,
  initPersistedControls,
  randomColor,
  shuffleArray,
} from "./demo-utils.js";

initEngineBadge();
initPersistedControls();

const propsToMonitor = ["background-color", "scale", "opacity", "translate"];

const entryExitAnimations = {
  entry: {
    from: {
      opacity: 0,
      scale: "0 1",
      translate: "0% 50%",
    },
    to: {
      opacity: 1,
      scale: "1 1",
      translate: "0% 0%",
    },
    duration: 350,
    easing: "cubic-bezier(0.3333, 1, 0.6667, 1)", // out(3)
    styles: {
      transformOrigin: "100% 0%",
    },
  },
  normal: {
    opacity: 1,
    scale: "1 1",
    translate: "0% 0%",
  },
};

let addedCount = 0;

const labelForIndex = (index) => {
  if (index < 26) return String.fromCharCode(65 + index);
  return String(index + 1);
};

document.querySelector("#add").addEventListener("click", () => {
  addedCount += 1;

  const $newBox = document.createElement("div");
  $newBox.classList.add("box");
  $newBox.style.viewTransitionName = `box-${window.crypto.randomUUID()}`;
  $newBox.style.order = document.querySelectorAll(".wrapper > .box").length;
  $newBox.style.backgroundColor = randomColor();

  const $label = document.createElement("span");
  $label.classList.add("box-label");
  $label.textContent = labelForIndex(addedCount);
  $newBox.appendChild($label);

  const mutateTheDOM = () => {
    document.querySelector(".wrapper").appendChild($newBox);
  };

  if (!document.startViewTransition) {
    mutateTheDOM();
    return;
  }

  if (!document.querySelector("#use-retargetable").checked) {
    document.startViewTransition(mutateTheDOM);
    return;
  }

  const $boxes = document.querySelectorAll(".wrapper > .box");

  startRetargetableViewTransition({
    elements: [
      {
        element: $newBox,
        propsToMonitor,
        entryExitAnimations,
      },
      ...[...$boxes].map(($box) => ({
        element: $box,
        propsToMonitor,
        entryExitAnimations,
      })),
    ],
    animation: {
      duration: 250,
      easing: "cubic-bezier(0.3333, 0.6667, 0.6667, 1)", // outQuad
      timeScale: getTimeScale(),
    },
    update: mutateTheDOM,
  });
});

document.querySelector("#shuffle").addEventListener("click", () => {
  const mutateTheDOM = () => {
    const $boxes = document.querySelectorAll(".wrapper > .box");
    const newOrderValues = shuffleArray(Array.from($boxes.keys()));

    $boxes.forEach(($box, index) => {
      $box.style.backgroundColor = randomColor();
      $box.style.order = newOrderValues[index];
    });
  };

  if (!document.startViewTransition) {
    mutateTheDOM();
    return;
  }

  if (!document.querySelector("#use-retargetable").checked) {
    document.startViewTransition(mutateTheDOM);
    return;
  }

  const $boxes = document.querySelectorAll(".wrapper > .box");

  startRetargetableViewTransition({
    elements: [...$boxes].map(($box) => ({
      element: $box,
      propsToMonitor,
      entryExitAnimations,
    })),
    animation: {
      duration: 250,
      easing: "cubic-bezier(0.3333, 0.6667, 0.6667, 1)", // outQuad
      timeScale: getTimeScale(),
    },
    update: mutateTheDOM,
  });
});

document.querySelector("#reset").addEventListener("click", () => {
  addedCount = 0;
  document
    .querySelectorAll(".wrapper .box:not(:first-child)")
    .forEach(($box) => {
      $box.remove();
    });
  const $first = document.querySelector("#box_a");
  if ($first) {
    $first.style.order = "";
    $first.style.backgroundColor = "";
  }
});
