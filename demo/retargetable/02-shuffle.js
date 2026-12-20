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

  const propsToMonitor = ["background-color"];
  const $boxes = document.querySelectorAll(".wrapper > .box");

  startRetargetableViewTransition({
    elements: [...$boxes].map(($box) => ({
      element: $box,
      propsToMonitor,
    })),
    animation: {
      duration: 350,
      easing: "cubic-bezier(0.3333, 0.6667, 0.6667, 1)", // outQuad
      timeScale: getTimeScale(),
    },
    update: mutateTheDOM,
  });
});
