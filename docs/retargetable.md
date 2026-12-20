# Retargetable View Transitions

[View Demo](https://chrome.dev/view-transitions-toolkit/retargetable/)

Start interruptible, momentum-preserving View Transitions using accumulating Web Animations.

When an active View Transition is interrupted, calling `document.startViewTransition()` normally skips the active transition to its final state before capturing the next snapshot, causing a visual jump. `startRetargetableViewTransition` keeps in-flight animations running and layers new relative deltas on top—splitting `transform: translate()` onto `::view-transition-group()` and `transform: scale()` onto `::view-transition-image-pair()` with `composite: "add"`.

When supported, live mid-flight geometry is read directly via `CSSPseudoElement.prototype.getBoxQuads()`; otherwise, it automatically falls back to lightweight hidden mirror elements.

## `startRetargetableViewTransition`

```js
import { startRetargetableViewTransition } from "view-transitions-toolkit/retargetable";

startRetargetableViewTransition({
  elements: [
    {
      element: $box,
      propsToMonitor: ["background-color"],
    },
  ],
  animation: {
    duration: 350,
    easing: "cubic-bezier(0.3333, 0.6667, 0.6667, 1)",
  },
  update: () => {
    // Mutate the DOM
  },
});
```

### Options

- **`elements`** _(required)_: Array of element descriptors participating in the retargetable transition:
  - `element`: The `HTMLElement` (must have a unique `view-transition-name`).
  - `propsToMonitor` _(optional)_: Non-geometric CSS properties (e.g. `["background-color", "opacity"]`) whose mid-flight values should be committed before the next snapshot is captured.
  - `entryExitAnimations` _(optional)_: Custom `entry`, `exit`, and `normal` keyframe configurations for elements being inserted into or removed from the DOM mid-transition.
- **`animation`** _(required)_: Base timing configuration:
  - `duration`: Base animation duration in milliseconds.
  - `easing`: CSS timing function string.
  - `timeScale` _(optional)_: Multiplier applied to all durations (defaults to `1`; e.g. `4` for ¼× slow motion).
- **`update`** _(required)_: Callback (sync or async) that performs the DOM mutation.
- **`types`** _(optional)_: Array of View Transition Types passed through to `document.startViewTransition({ update, types })`.
- **`onDebug`** _(optional)_: Callback invoked after animations are attached with per-element geometry and active animation count snapshots.

### Entry and Exit Animations

```js
const entryExitAnimations = {
  entry: {
    from: { opacity: 0, scale: "0 1", translate: "0% 50%" },
    to: { opacity: 1, scale: "1 1", translate: "0% 0%" },
    duration: 350,
    easing: "cubic-bezier(0.3333, 1, 0.6667, 1)",
    styles: { transformOrigin: "100% 0%" },
  },
  exit: {
    from: { opacity: 1, scale: "1 1", translate: "0% 0%" },
    to: { opacity: 0, scale: "0 1", translate: "0% 50%" },
    duration: 350,
    easing: "cubic-bezier(0.3333, 1, 0.6667, 1)",
    styles: { transformOrigin: "50% 50%" },
  },
  normal: {
    opacity: 1,
    scale: "1 1",
    translate: "0% 0%",
  },
};

startRetargetableViewTransition({
  elements: [...$boxes].map(($box) => ({
    element: $box,
    propsToMonitor: ["background-color", "scale", "opacity", "translate"],
    entryExitAnimations,
  })),
  animation: {
    duration: 250,
    easing: "cubic-bezier(0.3333, 0.6667, 0.6667, 1)",
  },
  update: mutateTheDOM,
});
```
