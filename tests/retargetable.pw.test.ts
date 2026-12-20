/**
 * Copyright 2026 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { test, expect } from "@playwright/test";

test.describe("Retargetable View Transitions", () => {
  test("only exports startRetargetableViewTransition and does not pollute globals", async ({
    page,
  }) => {
    await page.goto("http://localhost:7357/tests/spa/boxes.html");

    const result = await page.evaluate(async () => {
      const globalsBefore = new Set(Object.getOwnPropertyNames(window));
      const mod = await import("/dist/retargetable.js");
      const globalsAfter = Object.getOwnPropertyNames(window);
      const addedGlobals = globalsAfter.filter(
        (key) => !globalsBefore.has(key),
      );

      return {
        exports: Object.keys(mod),
        exportType: typeof mod.startRetargetableViewTransition,
        addedGlobals,
      };
    });

    expect(result.exports).toEqual(["startRetargetableViewTransition"]);
    expect(result.exportType).toBe("function");
    expect(result.addedGlobals).toEqual([]);
  });

  test("stacks accumulating translate and scale animations on mid-flight retarget and cleans up", async ({
    page,
  }) => {
    await page.goto("http://localhost:7357/tests/spa/boxes.html");

    const result = await page.evaluate(async () => {
      const { startRetargetableViewTransition } =
        await import("/dist/retargetable.js");

      const $box = document.getElementById("box1") as HTMLElement;
      $box.style.position = "fixed";
      $box.style.left = "40px";
      $box.style.top = "40px";
      $box.style.backgroundColor = "rgb(200, 100, 100)";

      let debugActiveCount = 0;

      await startRetargetableViewTransition({
        elements: [{ element: $box, propsToMonitor: ["background-color"] }],
        animation: { duration: 500, easing: "linear" },
        update: () => {
          $box.style.left = "240px";
          $box.style.top = "80px";
          $box.style.width = "40px";
          $box.style.height = "40px";
          $box.style.backgroundColor = "rgb(100, 180, 100)";
        },
      });

      await new Promise((r) => setTimeout(r, 100));

      const t2 = await startRetargetableViewTransition({
        elements: [{ element: $box, propsToMonitor: ["background-color"] }],
        animation: { duration: 500, easing: "linear" },
        update: () => {
          $box.style.left = "120px";
          $box.style.top = "220px";
          $box.style.width = "60px";
          $box.style.height = "60px";
          $box.style.backgroundColor = "rgb(100, 120, 220)";
        },
        onDebug: (entries) => {
          debugActiveCount = entries[0]?.activeGroupAnimations ?? 0;
        },
      });

      const groupWaapi = document
        .getAnimations()
        .filter(
          (a) =>
            !(a instanceof CSSAnimation) &&
            a.effect instanceof KeyframeEffect &&
            a.effect.pseudoElement === "::view-transition-group(box1)",
        );

      const pairWaapi = document
        .getAnimations()
        .filter(
          (a) =>
            !(a instanceof CSSAnimation) &&
            a.effect instanceof KeyframeEffect &&
            a.effect.pseudoElement === "::view-transition-image-pair(box1)",
        );

      const midFlight = {
        groupCount: groupWaapi.length,
        pairCount: pairWaapi.length,
        allAdditive: [...groupWaapi, ...pairWaapi].every(
          (a) => (a.effect as KeyframeEffect).composite === "add",
        ),
        debugActiveCount,
      };

      await t2.finished;

      return {
        midFlight,
        fakesAfterFinish: document.querySelectorAll(".fake-vt-group").length,
        injectedCssAfterFinish:
          document.getElementById("injectedcss")?.textContent ?? "",
      };
    });

    expect(result.midFlight.groupCount).toBe(2);
    expect(result.midFlight.pairCount).toBe(2);
    expect(result.midFlight.allAdditive).toBe(true);
    expect(result.midFlight.debugActiveCount).toBe(2);
    expect(result.fakesAfterFinish).toBe(0);
    expect(result.injectedCssAfterFinish).toBe("");
  });

  test("cleans up mirrors and WAAPI animations when interrupted by a classic View Transition", async ({
    page,
  }) => {
    await page.goto("http://localhost:7357/tests/spa/boxes.html");

    const result = await page.evaluate(async () => {
      const { startRetargetableViewTransition } =
        await import("/dist/retargetable.js");

      const $box = document.getElementById("box1") as HTMLElement;
      $box.style.position = "fixed";
      $box.style.left = "40px";
      $box.style.top = "40px";

      await startRetargetableViewTransition({
        elements: [{ element: $box }],
        animation: { duration: 600, easing: "linear" },
        update: () => {
          $box.style.left = "260px";
        },
      });

      await new Promise((r) => setTimeout(r, 100));

      const classic = document.startViewTransition(() => {
        $box.style.left = "80px";
      });
      await classic.ready;

      const staleWaapiCount = document
        .getAnimations()
        .filter(
          (a) =>
            !(a instanceof CSSAnimation) &&
            a.effect instanceof KeyframeEffect &&
            a.effect.pseudoElement?.startsWith("::view-transition-"),
        ).length;

      const fakesDuringClassic =
        document.querySelectorAll(".fake-vt-group").length;

      await classic.finished;

      return { staleWaapiCount, fakesDuringClassic };
    });

    expect(result.staleWaapiCount).toBe(0);
    expect(result.fakesDuringClassic).toBe(0);
  });
});
