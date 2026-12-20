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
} from "./demo-utils.js";

initEngineBadge();
initPersistedControls();

const $wrapper = document.querySelector("#wrapper");
const $removeBtn = document.querySelector("#remove");
const $addBtn = document.querySelector("#add");
const $resetBtn = document.querySelector("#reset");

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
  exit: {
    from: {
      opacity: 1,
      scale: "1 1",
      translate: "0% 0%",
    },
    to: {
      opacity: 0,
      scale: "0 1",
      translate: "0% 50%",
    },
    duration: 350,
    easing: "cubic-bezier(0.3333, 1, 0.6667, 1)", // out(3)
    styles: {
      transformOrigin: "50% 50%",
    },
  },
  normal: {
    opacity: 1,
    scale: "1 1",
    translate: "0% 0%",
  },
};

const initialColors = [
  "#d8cfc4",
  "#b8c4bb",
  "#c9b8b3",
  "#b8c2cc",
  "#dfd3be",
  "#c7c2ce",
];
let nextIndex = 0;

const labelForIndex = (index) => {
  if (index < 26) return String.fromCharCode(65 + index);
  return String(index + 1);
};

const createBoxElement = (label, color) => {
  const $box = document.createElement("button");
  $box.type = "button";
  $box.classList.add("box");
  $box.style.viewTransitionName = `box-${window.crypto.randomUUID()}`;
  $box.style.backgroundColor = color;
  $box.setAttribute("aria-label", `Remove box ${label}`);

  const $label = document.createElement("span");
  $label.classList.add("box-label");
  $label.textContent = label;
  $box.appendChild($label);

  const $hint = document.createElement("span");
  $hint.classList.add("box-remove-hint");
  $hint.setAttribute("aria-hidden", "true");
  $hint.textContent = "× remove";
  $box.appendChild($hint);

  return $box;
};

const updateButtons = () => {
  $removeBtn.disabled = $wrapper.querySelectorAll(".box").length === 0;
};

const populateInitialBoxes = () => {
  $wrapper.replaceChildren();
  nextIndex = 0;
  for (const color of initialColors) {
    $wrapper.appendChild(createBoxElement(labelForIndex(nextIndex), color));
    nextIndex += 1;
  }
  updateButtons();
};

const removeBox = ($targetBox) => {
  if (!$targetBox || !$targetBox.isConnected) return;

  const $boxes = [...$wrapper.querySelectorAll(".box")];

  const mutateTheDOM = () => {
    $targetBox.remove();
    updateButtons();
  };

  if (!document.startViewTransition) {
    mutateTheDOM();
    return;
  }

  if (!document.querySelector("#use-retargetable").checked) {
    document.startViewTransition(mutateTheDOM);
    return;
  }

  startRetargetableViewTransition({
    elements: $boxes.map(($box) => ({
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
};

const addBox = () => {
  const $newBox = createBoxElement(labelForIndex(nextIndex), randomColor());
  nextIndex += 1;

  const mutateTheDOM = () => {
    $wrapper.appendChild($newBox);
    updateButtons();
  };

  if (!document.startViewTransition) {
    mutateTheDOM();
    return;
  }

  if (!document.querySelector("#use-retargetable").checked) {
    document.startViewTransition(mutateTheDOM);
    return;
  }

  const $boxes = [...$wrapper.querySelectorAll(".box")];

  startRetargetableViewTransition({
    elements: [
      {
        element: $newBox,
        propsToMonitor,
        entryExitAnimations,
      },
      ...$boxes.map(($box) => ({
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
};

$removeBtn.addEventListener("click", () => {
  const $boxes = $wrapper.querySelectorAll(".box");
  const $last = $boxes[$boxes.length - 1];
  if ($last) removeBox($last);
});

$wrapper.addEventListener("click", (e) => {
  const $box = e.target instanceof Element ? e.target.closest(".box") : null;
  if ($box) removeBox($box);
});

$addBtn.addEventListener("click", addBox);
$resetBtn.addEventListener("click", populateInitialBoxes);

populateInitialBoxes();
