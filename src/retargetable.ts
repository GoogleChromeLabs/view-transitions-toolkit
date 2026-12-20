/**
 * Copyright 2026 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

export interface RetargetableAnimationOptions {
  duration: number;
  easing: string;
  timeScale?: number;
}

export interface RetargetableKeyframeConfig {
  from?: Record<string, string | number>;
  to?: Record<string, string | number>;
  duration?: number;
  easing?: string;
  styles?: Record<string, string>;
}

export interface RetargetableEntryExitAnimations {
  entry?: RetargetableKeyframeConfig;
  exit?: RetargetableKeyframeConfig;
  normal?: Record<string, string | number>;
}

export interface RetargetableElementConfig {
  element: HTMLElement;
  propsToMonitor?: string[];
  entryExitAnimations?: RetargetableEntryExitAnimations;
}

export interface RetargetableDebugEntry {
  mode: "pseudo-element" | "fake-element";
  element: HTMLElement;
  vtName: string;
  activeGroupAnimations: number;
  visualBoxRect: { before: DOMRectReadOnly | null };
  boxRect: { before: DOMRectReadOnly | null; after: DOMRectReadOnly | null };
  propValues: {
    before: Record<string, string>;
    after: Record<string, string>;
  };
}

export interface StartRetargetableViewTransitionOptions {
  elements: RetargetableElementConfig[];
  animation: RetargetableAnimationOptions;
  update: () => void | Promise<void>;
  types?: string[];
  onDebug?: (entries: RetargetableDebugEntry[]) => void;
}

interface PseudoElementWithBoxQuads {
  getBoxQuads?: () => Array<{ getBounds: () => DOMRectReadOnly }>;
}

interface ElementWithPseudo extends HTMLElement {
  pseudo?: (selector: string) => PseudoElementWithBoxQuads | null;
}

interface DocumentWithTypedViewTransition extends Document {
  startViewTransition(
    callbackOptions:
      | (() => void | Promise<void>)
      | { update: () => void | Promise<void>; types?: string[] },
  ): ViewTransition;
}

interface TrackedElementRecord {
  propsToMonitor: string[];
  boxRect: { before: DOMRectReadOnly | null; after: DOMRectReadOnly | null };
  visualBoxRect: { before: DOMRectReadOnly | null };
  styles: {
    before: CSSStyleDeclaration | null;
    after: CSSStyleDeclaration | null;
  };
  lastKnownViewTransitionName: string | null;
  propValues: {
    before: Record<string, string>;
    after: Record<string, string>;
  };
  entryExitAnimations?: RetargetableEntryExitAnimations;
  isEntryAnimation: boolean;
  isExitAnimation: boolean;
  exitRect: DOMRectReadOnly | null;
  exitStartTime: number;
  exitDuration: number;
  exitEasing: string | null;
  groupStyles: Record<string, string>;
  hasAnimated: boolean;
  lastAnimatedRect: DOMRectReadOnly | null;
  pendingBeforeRect: DOMRectReadOnly | null;
  pendingBeforeProps: Record<string, string> | null;
  $fakeVTGroup: HTMLDivElement | null;
  $fakeVTImagePair: HTMLDivElement | null;
  $fakeVTContents: HTMLDivElement;
}

interface ContinuingExitEntry {
  element: HTMLElement;
  tracked: TrackedElementRecord;
  remaining: number;
  savedCssText: string;
}

interface SplitRelativeKeyframes {
  groupKeyframes: Keyframe[] | null;
  pairKeyframes: Keyframe[] | null;
}

// Tracked element state across retargeted transition chains
const trackedElements = new WeakMap<HTMLElement, TrackedElementRecord>();
const trackedElementSet = new Set<HTMLElement>();

// Elements currently mid-exit from a skipped transition so they finish exiting smoothly
const activeExitingElements = new Set<HTMLElement>();

// Manually tracked active View Transition & monotonic token to distinguish retarget skips from external skips
let activeViewTransition: ViewTransition | null = null;
let activeTransitionToken = 0;

// Direct references to WAAPI animations we created on ::view-transition-* pseudo-elements.
// Keeping references ensures cleanup cancels them even during the window between a transition
// being skipped and a subsequent View Transition creating new pseudo-elements (when
// document.getAnimations() in Firefox omits animations for currently non-existent pseudos).
const activePseudoAnimations = new Set<Animation>();

// Geometric properties driven on ::view-transition-group() and ::view-transition-image-pair()
const geometricProps = ["scale", "translate", "rotate", "transform"];

// Feature-detects Element.prototype.pseudo + CSSPseudoElement.prototype.getBoxQuads
const supportsPseudoBoxQuads = (): boolean => {
  const globalObj = globalThis as unknown as {
    CSSPseudoElement?: {
      new (...args: unknown[]): unknown;
      prototype?: object;
    };
  };
  return (
    typeof Element !== "undefined" &&
    typeof (Element.prototype as ElementWithPseudo).pseudo === "function" &&
    typeof globalObj.CSSPseudoElement === "function" &&
    Boolean(
      globalObj.CSSPseudoElement.prototype &&
      "getBoxQuads" in globalObj.CSSPseudoElement.prototype,
    )
  );
};

/**
 * Starts a retargetable View Transition using accumulating Web Animations.
 *
 * Dispatches upfront to the `CSSPseudoElement.getBoxQuads()` path when supported,
 * or to the injected mirror-element fallback path otherwise.
 *
 * @param options - Configuration for elements, timing, DOM mutation callback, and optional debug hook.
 * @returns The created ViewTransition instance.
 */
export const startRetargetableViewTransition = (
  options: StartRetargetableViewTransitionOptions,
): Promise<ViewTransition> => {
  if (supportsPseudoBoxQuads()) {
    return startWithPseudoElement(options);
  }
  return startWithFakeElements(options);
};

/************************************************
 * STRATEGY 1: CSSPseudoElement.getBoxQuads()
 ************************************************/

const startWithPseudoElement = async (
  options: StartRetargetableViewTransitionOptions,
): Promise<ViewTransition> => {
  const { easing } = options.animation;
  const transitionToken = ++activeTransitionToken;
  const wasActive = Boolean(activeViewTransition);

  // Starting a fresh chain: guarantee no leftover tracked state or WAAPI animations remain
  if (!wasActive) {
    cleanupAllTracked();
  }

  // 1. Initialize or reset tracked element records (no $fakeVTGroup needed)
  for (const {
    element,
    propsToMonitor,
    entryExitAnimations,
  } of options.elements) {
    if (!trackedElements.has(element)) {
      const $fakeVTContents = createHiddenDiv();
      document.body.appendChild($fakeVTContents);

      trackedElements.set(
        element,
        createTrackedRecord({
          propsToMonitor,
          entryExitAnimations,
          $fakeVTGroup: null,
          $fakeVTImagePair: null,
          $fakeVTContents,
        }),
      );
      trackedElementSet.add(element);
    } else {
      resetTrackedRecord(
        trackedElements.get(element)!,
        element,
        entryExitAnimations,
      );
    }
  }

  // 2. Capture before-state (discrete rects for relative deltas, live pseudo bounds via getBoxQuads(), non-geometric props via $fakeVTContents)
  for (const { element } of options.elements) {
    const tracked = trackedElements.get(element)!;

    if (!element.isConnected) {
      tracked.isEntryAnimation = true;
      continue;
    }

    // Save view-transition-name while element is connected (getComputedStyle becomes empty once detached on exit)
    const currentVtName = getComputedStyle(element).viewTransitionName;
    if (currentVtName && currentVtName !== "none") {
      tracked.lastKnownViewTransitionName = currentVtName;
    }

    if (wasActive && tracked.hasAnimated) {
      // Relative accumulating deltas are computed from the last animated discrete rect
      tracked.boxRect.before =
        tracked.lastAnimatedRect ?? element.getBoundingClientRect();
      const vtName = tracked.lastKnownViewTransitionName;
      tracked.visualBoxRect.before =
        (vtName ? getPseudoBounds(vtName) : null) ?? tracked.boxRect.before;
      commitAndCopyNonGeometricProps(element, tracked);
    } else if (wasActive && tracked.pendingBeforeRect) {
      // Previous transition was interrupted before t.ready: preserve the last visually painted state
      tracked.boxRect.before = tracked.pendingBeforeRect;
      tracked.visualBoxRect.before = tracked.pendingBeforeRect;
      restorePendingBeforeProps(element, tracked);
    } else {
      tracked.boxRect.before = element.getBoundingClientRect();
      tracked.visualBoxRect.before = tracked.boxRect.before;
      tracked.pendingBeforeRect = tracked.boxRect.before;
      readNonGeometricPropsFromElement(element, tracked, "before");
      tracked.pendingBeforeProps = { ...tracked.propValues.before };
    }

    tracked.isEntryAnimation = false;
  }

  // 3. Re-attach any still-exiting elements as temporary ghosts so the next old snapshot captures them
  const continuingExits = wasActive
    ? prepareExitingGhosts(options.elements, "pseudo")
    : [];

  // 4. Skip any active View Transition and start the new one
  if (activeViewTransition) {
    activeViewTransition.skipTransition();
  }

  const t = callStartViewTransition(async () => {
    await options.update();
    removeExitingGhosts(continuingExits);
  }, options.types);

  t.ready.catch(() => {});
  activeViewTransition = t;
  attachFinishedCleanup(t, transitionToken);

  try {
    await t.updateCallbackDone;
  } catch {
    return t;
  }

  // If another retargetable transition already superseded this one, bail out cleanly
  if (activeTransitionToken !== transitionToken) {
    return t;
  }

  const $injectedCss = getInjectedCssElement();
  $injectedCss.textContent = "";

  // 5. Capture after-state
  captureAfterState(options.elements, options.animation);

  // 6. Wait for snapshots
  try {
    await t.ready;
  } catch {
    return t;
  }

  if (activeTransitionToken !== transitionToken) {
    return t;
  }

  const debugEntries: RetargetableDebugEntry[] = [];

  // 7. Re-apply CSS for any continuing exits (their WAAPI animations remain alive on pseudo-elements)
  for (const exitEntry of continuingExits) {
    const { tracked, remaining } = exitEntry;
    const exitEasing = tracked.exitEasing || easing;
    $injectedCss.textContent += buildContinuingExitCss(
      tracked,
      remaining,
      exitEasing,
    );
    animateContinuingExitContents(tracked, remaining, exitEasing);
  }

  // 8. Layer new relative animations: translate on ::view-transition-group(), scale on ::view-transition-image-pair()
  for (const { element } of options.elements) {
    const tracked = trackedElements.get(element)!;
    syncEntryExitRects(tracked);

    const vtName = resolveVtName(tracked);
    const groupSelector = `::view-transition-group(${vtName})`;
    const pairSelector = `::view-transition-image-pair(${vtName})`;
    const { groupKeyframes, pairKeyframes } = buildRelativeKeyframes(tracked);
    const { duration: elemDuration, easing: elemEasing } = resolveElementTiming(
      tracked,
      options.animation,
    );
    const groupFill: FillMode = tracked.isExitAnimation ? "both" : "backwards";

    $injectedCss.textContent += buildGroupInjectedCss(
      tracked,
      vtName,
      elemDuration,
      elemEasing,
    );

    if (groupKeyframes) {
      trackPseudoAnimation(
        document.documentElement.animate(groupKeyframes, {
          duration: elemDuration,
          easing: elemEasing,
          fill: groupFill,
          composite: "add",
          pseudoElement: groupSelector,
        }),
      );
    }

    if (pairKeyframes) {
      trackPseudoAnimation(
        document.documentElement.animate(pairKeyframes, {
          duration: elemDuration,
          easing: elemEasing,
          fill: groupFill,
          composite: "add",
          pseudoElement: pairSelector,
        }),
      );
    }

    animateFakeContents(tracked, elemDuration, elemEasing);
    tracked.hasAnimated = true;
    tracked.lastAnimatedRect = tracked.boxRect.after;
    tracked.pendingBeforeRect = null;
    tracked.pendingBeforeProps = null;

    debugEntries.push({
      mode: "pseudo-element",
      element,
      vtName,
      activeGroupAnimations: countPseudoWaapiAnimations(groupSelector),
      visualBoxRect: tracked.visualBoxRect,
      boxRect: tracked.boxRect,
      propValues: tracked.propValues,
    });
  }

  options.onDebug?.(debugEntries);

  return t;
};

/************************************************
 * STRATEGY 2: FAKE-ELEMENT FALLBACK
 ************************************************/

const startWithFakeElements = async (
  options: StartRetargetableViewTransitionOptions,
): Promise<ViewTransition> => {
  const { easing } = options.animation;
  const transitionToken = ++activeTransitionToken;
  const wasActive = Boolean(activeViewTransition);

  // Starting a fresh chain: guarantee no leftover $fakeVTGroup nodes or stale WAAPI animations remain
  if (!wasActive) {
    cleanupAllTracked();
  }

  // 1. Initialize or reset tracked element records (with $fakeVTGroup -> $fakeVTImagePair -> $fakeVTContents mirrors)
  for (const {
    element,
    propsToMonitor,
    entryExitAnimations,
  } of options.elements) {
    if (!trackedElements.has(element)) {
      const $fakeVTGroup = createHiddenDiv();
      $fakeVTGroup.style.outline = "1px solid hotpink";
      $fakeVTGroup.classList.add("fake-vt-group");
      document.body.appendChild($fakeVTGroup);

      const $fakeVTImagePair = createHiddenDiv();
      $fakeVTImagePair.style.position = "static";
      $fakeVTImagePair.style.visibility = "inherit";
      $fakeVTImagePair.style.width = "100%";
      $fakeVTImagePair.style.height = "100%";
      $fakeVTImagePair.style.transformOrigin = "center";
      $fakeVTGroup.appendChild($fakeVTImagePair);

      const $fakeVTContents = createHiddenDiv();
      $fakeVTContents.style.position = "static";
      $fakeVTContents.style.visibility = "inherit";
      $fakeVTContents.style.width = "100%";
      $fakeVTContents.style.height = "100%";
      $fakeVTContents.style.outline = "1px solid lime";
      $fakeVTContents.style.outlineOffset = "-1px";
      $fakeVTImagePair.appendChild($fakeVTContents);

      trackedElements.set(
        element,
        createTrackedRecord({
          propsToMonitor,
          entryExitAnimations,
          $fakeVTGroup,
          $fakeVTImagePair,
          $fakeVTContents,
        }),
      );
      trackedElementSet.add(element);
    } else {
      resetTrackedRecord(
        trackedElements.get(element)!,
        element,
        entryExitAnimations,
      );
    }
  }

  // 2. Capture before-state (discrete rects for relative deltas, live visual bounds from $fakeVTImagePair, non-geometric props from $fakeVTContents)
  for (const { element } of options.elements) {
    const tracked = trackedElements.get(element)!;

    if (!element.isConnected) {
      tracked.isEntryAnimation = true;
      continue;
    }

    // Save view-transition-name while element is connected (getComputedStyle becomes empty once detached on exit)
    const currentVtName = getComputedStyle(element).viewTransitionName;
    if (currentVtName && currentVtName !== "none") {
      tracked.lastKnownViewTransitionName = currentVtName;
    }

    if (wasActive && tracked.hasAnimated) {
      // Relative accumulating deltas are computed from the last animated discrete rect
      tracked.boxRect.before =
        tracked.lastAnimatedRect ?? element.getBoundingClientRect();
      tracked.visualBoxRect.before =
        tracked.$fakeVTImagePair!.getBoundingClientRect();
      commitAndCopyNonGeometricProps(element, tracked);
    } else if (wasActive && tracked.pendingBeforeRect) {
      // Previous transition was interrupted before t.ready: preserve the last visually painted state
      tracked.boxRect.before = tracked.pendingBeforeRect;
      tracked.visualBoxRect.before = tracked.pendingBeforeRect;
      restorePendingBeforeProps(element, tracked);
    } else {
      tracked.boxRect.before = element.getBoundingClientRect();
      tracked.visualBoxRect.before = tracked.boxRect.before;
      tracked.pendingBeforeRect = tracked.boxRect.before;
      readNonGeometricPropsFromElement(element, tracked, "before");
      tracked.pendingBeforeProps = { ...tracked.propValues.before };
    }

    tracked.isEntryAnimation = false;
  }

  // 3. Re-attach any still-exiting elements as temporary ghosts so the next old snapshot captures them
  const continuingExits = wasActive
    ? prepareExitingGhosts(options.elements, "fake")
    : [];

  // 4. Skip any active View Transition and start the new one
  if (activeViewTransition) {
    activeViewTransition.skipTransition();
  }

  const t = callStartViewTransition(async () => {
    await options.update();
    removeExitingGhosts(continuingExits);
  }, options.types);

  t.ready.catch(() => {});
  activeViewTransition = t;
  attachFinishedCleanup(t, transitionToken);

  try {
    await t.updateCallbackDone;
  } catch {
    return t;
  }

  // If another retargetable transition already superseded this one, bail out cleanly
  if (activeTransitionToken !== transitionToken) {
    return t;
  }

  const $injectedCss = getInjectedCssElement();
  $injectedCss.textContent = "";

  // 5. Capture after-state
  captureAfterState(options.elements, options.animation);

  // 6. Wait for snapshots
  try {
    await t.ready;
  } catch {
    return t;
  }

  if (activeTransitionToken !== transitionToken) {
    return t;
  }

  const debugEntries: RetargetableDebugEntry[] = [];

  // 7. Re-apply CSS and clone active exit animations for continuing exits
  for (const exitEntry of continuingExits) {
    const { tracked, remaining } = exitEntry;
    const vtName = tracked.lastKnownViewTransitionName!;
    const groupSelector = `::view-transition-group(${vtName})`;
    const pairSelector = `::view-transition-image-pair(${vtName})`;
    const exitEasing = tracked.exitEasing || easing;

    $injectedCss.textContent += buildContinuingExitCss(
      tracked,
      remaining,
      exitEasing,
    );

    cancelPseudoWaapiAnimations(groupSelector);
    cancelPseudoWaapiAnimations(pairSelector);
    applyAnimations(
      tracked.$fakeVTGroup!.getAnimations(),
      document.documentElement,
      groupSelector,
    );
    applyAnimations(
      tracked.$fakeVTImagePair!.getAnimations(),
      document.documentElement,
      pairSelector,
    );

    animateContinuingExitContents(tracked, remaining, exitEasing);
  }

  // 8. Drive $fakeVTGroup (translate) + $fakeVTImagePair (scale) mirrors and clone onto pseudo-elements
  for (const { element } of options.elements) {
    const tracked = trackedElements.get(element)!;
    syncEntryExitRects(tracked);

    const vtName = resolveVtName(tracked);
    const groupSelector = `::view-transition-group(${vtName})`;
    const pairSelector = `::view-transition-image-pair(${vtName})`;
    const { groupKeyframes, pairKeyframes } = buildRelativeKeyframes(tracked);
    const { duration: elemDuration, easing: elemEasing } = resolveElementTiming(
      tracked,
      options.animation,
    );
    const groupFill: FillMode = tracked.isExitAnimation ? "both" : "backwards";

    $injectedCss.textContent += buildGroupInjectedCss(
      tracked,
      vtName,
      elemDuration,
      elemEasing,
    );

    // Keep mirror elements in sync for live bounding-rect reads, Debug view, and cross-browser animation cloning
    positionFakeGroup(tracked);

    if (groupKeyframes) {
      tracked.$fakeVTGroup!.animate(groupKeyframes, {
        duration: elemDuration,
        easing: elemEasing,
        fill: groupFill,
        composite: "add",
      });
    }

    if (pairKeyframes) {
      tracked.$fakeVTImagePair!.animate(pairKeyframes, {
        duration: elemDuration,
        easing: elemEasing,
        fill: groupFill,
        composite: "add",
      });
    }

    // Cancel stale pseudo animations and clone from mirrors with negative delay offsets so compositor
    // timelines stay in sync across skipped transitions in Chromium (crbug.com/480074843) and Safari
    cancelPseudoWaapiAnimations(groupSelector);
    cancelPseudoWaapiAnimations(pairSelector);
    applyAnimations(
      tracked.$fakeVTGroup!.getAnimations(),
      document.documentElement,
      groupSelector,
    );
    applyAnimations(
      tracked.$fakeVTImagePair!.getAnimations(),
      document.documentElement,
      pairSelector,
    );

    animateFakeContents(tracked, elemDuration, elemEasing);
    tracked.hasAnimated = true;
    tracked.lastAnimatedRect = tracked.boxRect.after;
    tracked.pendingBeforeRect = null;
    tracked.pendingBeforeProps = null;

    debugEntries.push({
      mode: "fake-element",
      element,
      vtName,
      activeGroupAnimations: countPseudoWaapiAnimations(groupSelector),
      visualBoxRect: tracked.visualBoxRect,
      boxRect: tracked.boxRect,
      propValues: tracked.propValues,
    });
  }

  options.onDebug?.(debugEntries);

  return t;
};

/************************************************
 * MODULE-PRIVATE HELPERS
 ************************************************/

const callStartViewTransition = (
  update: () => void | Promise<void>,
  types?: string[],
): ViewTransition => {
  const doc = document as DocumentWithTypedViewTransition;
  if (types && "ViewTransitionTypeSet" in window) {
    return doc.startViewTransition({ update, types });
  }
  return doc.startViewTransition(update);
};

const createHiddenDiv = (): HTMLDivElement => {
  const $el = document.createElement("div");
  $el.style.position = "fixed";
  $el.style.visibility = "hidden";
  $el.setAttribute("inert", "inert");
  return $el;
};

const createTrackedRecord = ({
  propsToMonitor,
  entryExitAnimations,
  $fakeVTGroup,
  $fakeVTImagePair,
  $fakeVTContents,
}: {
  propsToMonitor?: string[];
  entryExitAnimations?: RetargetableEntryExitAnimations;
  $fakeVTGroup: HTMLDivElement | null;
  $fakeVTImagePair: HTMLDivElement | null;
  $fakeVTContents: HTMLDivElement;
}): TrackedElementRecord => ({
  propsToMonitor: (propsToMonitor ?? []).map((p) =>
    p.includes("-") ? kebabToCamel(p) : p,
  ),
  boxRect: { before: null, after: null },
  visualBoxRect: { before: null },
  styles: { before: null, after: null },
  lastKnownViewTransitionName: null,
  propValues: { before: {}, after: {} },
  entryExitAnimations,
  isEntryAnimation: false,
  isExitAnimation: false,
  exitRect: null,
  exitStartTime: 0,
  exitDuration: 0,
  exitEasing: null,
  groupStyles: {},
  hasAnimated: false,
  lastAnimatedRect: null,
  pendingBeforeRect: null,
  pendingBeforeProps: null,
  $fakeVTGroup,
  $fakeVTImagePair,
  $fakeVTContents,
});

const resetTrackedRecord = (
  tracked: TrackedElementRecord,
  element: HTMLElement,
  entryExitAnimations?: RetargetableEntryExitAnimations,
): void => {
  tracked.lastKnownViewTransitionName =
    tracked.styles.after?.viewTransitionName ??
    tracked.lastKnownViewTransitionName ??
    getComputedStyle(element).viewTransitionName;
  if (entryExitAnimations !== undefined) {
    tracked.entryExitAnimations = entryExitAnimations;
  }
  tracked.boxRect = { before: null, after: null };
  tracked.visualBoxRect = { before: null };
  tracked.styles = { before: null, after: null };
  tracked.propValues = { before: {}, after: {} };
};

const getPseudoBounds = (vtName: string): DOMRectReadOnly | null => {
  const root = document.documentElement as ElementWithPseudo;
  const pairPseudo = root.pseudo?.(`::view-transition-image-pair(${vtName})`);
  if (pairPseudo?.getBoxQuads) {
    const quads = pairPseudo.getBoxQuads();
    if (quads.length > 0) return quads[0].getBounds();
  }
  const groupPseudo = root.pseudo?.(`::view-transition-group(${vtName})`);
  if (!groupPseudo?.getBoxQuads) return null;
  const quads = groupPseudo.getBoxQuads();
  return quads.length > 0 ? quads[0].getBounds() : null;
};

const getStyleProp = (styles: CSSStyleDeclaration, prop: string): string =>
  (styles as unknown as Record<string, string>)[prop] ?? "";

const setStyleProp = (
  styles: CSSStyleDeclaration,
  prop: string,
  val: string,
): void => {
  (styles as unknown as Record<string, string>)[prop] = val;
};

const commitAndCopyNonGeometricProps = (
  element: HTMLElement,
  tracked: TrackedElementRecord,
): void => {
  const contentsAnimations = tracked.$fakeVTContents.getAnimations();
  contentsAnimations.forEach((animation) => {
    animation.pause();
    animation.commitStyles();
  });

  tracked.styles.before = getComputedStyle(tracked.$fakeVTContents);
  for (const prop of tracked.propsToMonitor) {
    if (!geometricProps.includes(prop)) {
      tracked.propValues.before[prop] = getStyleProp(
        tracked.styles.before,
        prop,
      );
    }
  }

  contentsAnimations.forEach((animation) => animation.cancel());

  for (const prop of tracked.propsToMonitor) {
    if (!geometricProps.includes(prop)) {
      setStyleProp(element.style, prop, tracked.propValues.before[prop]);
    }
  }
};

const restorePendingBeforeProps = (
  element: HTMLElement,
  tracked: TrackedElementRecord,
): void => {
  tracked.propValues.before = { ...(tracked.pendingBeforeProps ?? {}) };
  for (const [prop, val] of Object.entries(tracked.propValues.before)) {
    if (!geometricProps.includes(prop)) {
      setStyleProp(element.style, prop, val);
    }
  }
};

const readNonGeometricPropsFromElement = (
  element: HTMLElement,
  tracked: TrackedElementRecord,
  phase: "before" | "after",
): void => {
  const computed = getComputedStyle(element);
  tracked.styles[phase] = computed;
  for (const prop of tracked.propsToMonitor) {
    if (!geometricProps.includes(prop)) {
      tracked.propValues[phase][prop] = getStyleProp(computed, prop);
    }
  }
};

const prepareExitingGhosts = (
  currentElements: RetargetableElementConfig[],
  mode: "pseudo" | "fake",
): ContinuingExitEntry[] => {
  if (activeExitingElements.size === 0) return [];

  const currentSet = new Set(currentElements.map((e) => e.element));
  const continuingExits: ContinuingExitEntry[] = [];
  const now = performance.now();

  for (const element of [...activeExitingElements]) {
    // If the caller is explicitly transitioning this element again, stop treating it as a background exit
    if (currentSet.has(element)) {
      activeExitingElements.delete(element);
      continue;
    }

    const tracked = trackedElements.get(element);
    if (!tracked || !tracked.exitRect || !tracked.lastKnownViewTransitionName) {
      activeExitingElements.delete(element);
      continue;
    }

    const remaining = tracked.exitDuration - (now - tracked.exitStartTime);
    if (remaining <= 16) {
      cleanupSingleTracked(element);
      activeExitingElements.delete(element);
      continue;
    }

    // Commit mid-flight opacity / non-geometric styles from $fakeVTContents
    const contentsAnimations = tracked.$fakeVTContents.getAnimations();
    contentsAnimations.forEach((animation) => {
      animation.pause();
      animation.commitStyles();
    });
    const computedContents = getComputedStyle(tracked.$fakeVTContents);
    const midOpacity = computedContents.opacity;
    contentsAnimations.forEach((animation) => animation.cancel());

    // Also keep live bounds up to date if needed
    if (mode === "pseudo") {
      tracked.visualBoxRect.before =
        getPseudoBounds(tracked.lastKnownViewTransitionName) ??
        tracked.exitRect;
    } else if (tracked.$fakeVTImagePair) {
      tracked.visualBoxRect.before =
        tracked.$fakeVTImagePair.getBoundingClientRect();
    }

    // Temporarily re-attach element at its exitRect so the browser captures it in the new transition’s old snapshot
    const savedCssText = element.style.cssText;
    element.style.position = "fixed";
    element.style.left = `${tracked.exitRect.left}px`;
    element.style.top = `${tracked.exitRect.top}px`;
    element.style.width = `${tracked.exitRect.width}px`;
    element.style.height = `${tracked.exitRect.height}px`;
    element.style.margin = "0";
    element.style.boxSizing = "border-box";
    element.style.pointerEvents = "none";
    element.style.opacity = midOpacity;
    element.style.viewTransitionName = tracked.lastKnownViewTransitionName;
    document.body.appendChild(element);

    tracked.propValues.before.opacity = midOpacity;
    continuingExits.push({ element, tracked, remaining, savedCssText });
  }

  return continuingExits;
};

const removeExitingGhosts = (continuingExits: ContinuingExitEntry[]): void => {
  for (const { element, savedCssText } of continuingExits) {
    element.remove();
    element.style.cssText = savedCssText;
  }
};

const resolveElementTiming = (
  tracked: TrackedElementRecord,
  baseAnimation: RetargetableAnimationOptions,
): { duration: number; easing: string } => {
  const timeScale = baseAnimation.timeScale ?? 1;
  const special = tracked.isEntryAnimation
    ? tracked.entryExitAnimations?.entry
    : tracked.isExitAnimation
      ? tracked.entryExitAnimations?.exit
      : null;

  return {
    duration: (special?.duration ?? baseAnimation.duration) * timeScale,
    easing: special?.easing ?? baseAnimation.easing,
  };
};

const captureAfterState = (
  elements: RetargetableElementConfig[],
  baseAnimation: RetargetableAnimationOptions,
): void => {
  const now = performance.now();
  const timeScale = baseAnimation.timeScale ?? 1;

  for (const { element } of elements) {
    const tracked = trackedElements.get(element)!;

    if (!element.isConnected) {
      tracked.isExitAnimation = true;
      tracked.exitRect = tracked.boxRect.before;
      tracked.exitStartTime = now;
      tracked.exitDuration =
        (tracked.entryExitAnimations?.exit?.duration ??
          baseAnimation.duration) * timeScale;
      tracked.exitEasing =
        tracked.entryExitAnimations?.exit?.easing ?? baseAnimation.easing;
      activeExitingElements.add(element);
      continue;
    }

    if (tracked.entryExitAnimations?.normal) {
      for (const [prop, val] of Object.entries(
        tracked.entryExitAnimations.normal,
      )) {
        if (!geometricProps.includes(prop)) {
          setStyleProp(element.style, prop, String(val));
        }
      }
    }

    tracked.boxRect.after = element.getBoundingClientRect();
    readNonGeometricPropsFromElement(element, tracked, "after");
    tracked.isExitAnimation = false;
    activeExitingElements.delete(element);
  }
};

const syncEntryExitRects = (tracked: TrackedElementRecord): void => {
  if (tracked.isEntryAnimation) {
    tracked.boxRect.before = tracked.boxRect.after;
    tracked.visualBoxRect.before = tracked.boxRect.after;
    tracked.styles.before = tracked.styles.after;
    tracked.propValues.before = { ...tracked.propValues.after };
  }
  if (tracked.isExitAnimation) {
    tracked.boxRect.after = tracked.boxRect.before;
    tracked.styles.after = tracked.styles.before;
    tracked.propValues.after = { ...tracked.propValues.before };
  }
};

const resolveVtName = (tracked: TrackedElementRecord): string => {
  const vtName =
    tracked.lastKnownViewTransitionName ??
    tracked.styles.after?.viewTransitionName ??
    "";
  tracked.lastKnownViewTransitionName = vtName;
  return vtName;
};

const parseOriginToken = (
  token: string | undefined,
  axis: "x" | "y",
): number => {
  if (!token) return 0.5;
  const lower = token.toLowerCase();
  if (axis === "x") {
    if (lower === "left") return 0;
    if (lower === "right") return 1;
  } else {
    if (lower === "top") return 0;
    if (lower === "bottom") return 1;
  }
  if (lower === "center") return 0.5;
  if (lower.endsWith("%")) {
    const pct = parseFloat(lower);
    return Number.isFinite(pct) ? pct / 100 : 0.5;
  }
  return 0.5;
};

const parseTransformOriginRatio = (
  originStr: string | undefined,
): [number, number] => {
  if (!originStr) return [0.5, 0.5];
  const parts = originStr.trim().split(/\s+/);
  return [
    parseOriginToken(parts[0], "x"),
    parseOriginToken(parts[1] ?? parts[0], "y"),
  ];
};

const toTranslateFunction = (val: string | number): string => {
  const parts = String(val).trim().split(/\s+/);
  return `translate(${parts[0] ?? "0px"}, ${parts[1] ?? "0px"})`;
};

const toScaleFunction = (val: string | number): string => {
  const parts = String(val).trim().split(/\s+/);
  return `scale(${parts[0] ?? "1"}, ${parts[1] ?? parts[0] ?? "1"})`;
};

/**
 * Splits geometric deltas into pure `transform: translate(...)` keyframes for
 * ::view-transition-group() and pure `transform: scale(...)` keyframes for
 * ::view-transition-image-pair(). Pure translations commute additively and pure
 * scales commute multiplicatively under `composite: 'add'`, while avoiding
 * WebKit compositor bugs on individual `translate` additive animations.
 */
const buildRelativeKeyframes = (
  tracked: TrackedElementRecord,
): SplitRelativeKeyframes => {
  if (tracked.isEntryAnimation && tracked.entryExitAnimations?.entry) {
    return extractGeometricKeyframes(
      tracked.entryExitAnimations.entry,
      tracked.groupStyles,
    );
  }

  if (tracked.isExitAnimation && tracked.entryExitAnimations?.exit) {
    return extractGeometricKeyframes(
      tracked.entryExitAnimations.exit,
      tracked.groupStyles,
    );
  }

  const before = tracked.boxRect.before!;
  const after = tracked.boxRect.after!;

  const oldX = before.left;
  const oldY = before.top;
  const newX = after.left;
  const newY = after.top;

  const oldWidth = before.width;
  const newWidth = after.width;
  const oldHeight = before.height;
  const newHeight = after.height;

  // Align translation delta to the element’s persistent transform-origin pivot
  // so stacked multiplicative `scale` on image-pair + additive `translate` on group stay 100% continuous
  const [ox, oy] = parseTransformOriginRatio(
    tracked.groupStyles.transformOrigin,
  );
  const oldPivotX = oldX + oldWidth * ox;
  const oldPivotY = oldY + oldHeight * oy;
  const newPivotX = newX + newWidth * ox;
  const newPivotY = newY + newHeight * oy;

  const scaleX = newWidth > 0 ? oldWidth / newWidth : 1;
  const scaleY = newHeight > 0 ? oldHeight / newHeight : 1;

  return {
    groupKeyframes: [
      {
        transform: `translate(${oldPivotX - newPivotX}px, ${oldPivotY - newPivotY}px)`,
      },
      { transform: "translate(0px, 0px)" },
    ],
    pairKeyframes: [
      { transform: `scale(${scaleX}, ${scaleY})` },
      { transform: "scale(1, 1)" },
    ],
  };
};

const extractGeometricKeyframes = (
  config: RetargetableKeyframeConfig,
  groupStyles: Record<string, string>,
): SplitRelativeKeyframes => {
  if (config.styles) {
    // Preserve an existing transform-origin (e.g. an entering item interrupted into an exit)
    for (const [prop, val] of Object.entries(config.styles)) {
      if (!(prop in groupStyles)) {
        groupStyles[prop] = val;
      }
    }
  }

  const hasTranslate =
    config.from?.translate !== undefined || config.to?.translate !== undefined;
  const hasScale =
    config.from?.scale !== undefined || config.to?.scale !== undefined;

  const groupKeyframes = hasTranslate
    ? [
        { transform: toTranslateFunction(config.from?.translate ?? "0px 0px") },
        { transform: toTranslateFunction(config.to?.translate ?? "0px 0px") },
      ]
    : null;

  const pairKeyframes = hasScale
    ? [
        { transform: toScaleFunction(config.from?.scale ?? "1 1") },
        { transform: toScaleFunction(config.to?.scale ?? "1 1") },
      ]
    : null;

  return { groupKeyframes, pairKeyframes };
};

const serializeGroupStyles = (groupStyles: Record<string, string>): string =>
  Object.entries(groupStyles)
    .map(([prop, val]) => `${camelToKebab(prop)}: ${val};`)
    .join("\n\t\t\t");

const buildGroupInjectedCss = (
  tracked: TrackedElementRecord,
  vtName: string,
  duration: number,
  easing: string,
): string => {
  const escapedVtName = CSS.escape(vtName);
  const rect = tracked.boxRect.after!;
  const groupStylesCss = serializeGroupStyles(tracked.groupStyles);

  let css = `
		::view-transition-group(${escapedVtName}) {
			animation-name: none;
			animation-duration: ${duration}ms;
			transform: none;
			transform-origin: center;
			left: ${rect.left}px;
			top: ${rect.top}px;
			width: ${rect.width}px;
			height: ${rect.height}px;
		}
		::view-transition-image-pair(${escapedVtName}) {
			width: 100%;
			height: 100%;
			transform-origin: center;
			${groupStylesCss}
		}
	`;

  if (tracked.isEntryAnimation) {
    css += `
			html:root::view-transition-new(${escapedVtName}):only-child {
				animation-name: -ua-view-transition-fade-in;
				animation-duration: ${duration}ms;
				animation-timing-function: ${easing};
				transform-origin: initial;
			}
		`;
  }

  if (tracked.isExitAnimation) {
    css += `
			html:root::view-transition-old(${escapedVtName}):only-child {
				animation-name: -ua-view-transition-fade-out;
				animation-duration: ${duration}ms;
				animation-timing-function: ${easing};
				animation-fill-mode: forwards;
				transform-origin: initial;
			}
		`;
  }

  return css;
};

const buildContinuingExitCss = (
  tracked: TrackedElementRecord,
  remaining: number,
  easing: string,
): string => {
  const escapedVtName = CSS.escape(tracked.lastKnownViewTransitionName!);
  const rect = tracked.exitRect!;
  const groupStylesCss = serializeGroupStyles(tracked.groupStyles);

  return `
		::view-transition-group(${escapedVtName}) {
			animation-name: none;
			animation-duration: ${remaining}ms;
			transform: none;
			transform-origin: center;
			left: ${rect.left}px;
			top: ${rect.top}px;
			width: ${rect.width}px;
			height: ${rect.height}px;
		}
		::view-transition-image-pair(${escapedVtName}) {
			width: 100%;
			height: 100%;
			transform-origin: center;
			${groupStylesCss}
		}
		html:root::view-transition-old(${escapedVtName}):only-child {
			animation-name: -ua-view-transition-fade-out;
			animation-duration: ${remaining}ms;
			animation-timing-function: ${easing};
			animation-fill-mode: forwards;
			transform-origin: initial;
		}
	`;
};

const positionFakeGroup = (tracked: TrackedElementRecord): void => {
  const rect = tracked.boxRect.after!;
  const $group = tracked.$fakeVTGroup!;
  const $pair = tracked.$fakeVTImagePair!;
  $group.style.left = `${rect.left}px`;
  $group.style.top = `${rect.top}px`;
  $group.style.width = `${rect.width}px`;
  $group.style.height = `${rect.height}px`;
  $group.style.transformOrigin = "center";
  $pair.style.transformOrigin = "center";
  for (const [prop, val] of Object.entries(tracked.groupStyles)) {
    setStyleProp($pair.style, prop, val);
  }
};

const animateFakeContents = (
  tracked: TrackedElementRecord,
  duration: number,
  easing: string,
): void => {
  const keyframes: [
    Record<string, string | number>,
    Record<string, string | number>,
  ] = [{}, {}];
  for (const prop of tracked.propsToMonitor) {
    if (!geometricProps.includes(prop)) {
      keyframes[0][prop] = tracked.propValues.before[prop];
      keyframes[1][prop] = tracked.propValues.after[prop];
    }
  }

  const specialConfig = tracked.isEntryAnimation
    ? tracked.entryExitAnimations?.entry
    : tracked.isExitAnimation
      ? tracked.entryExitAnimations?.exit
      : null;

  if (specialConfig?.from) {
    for (const [prop, val] of Object.entries(specialConfig.from)) {
      if (!geometricProps.includes(prop)) {
        // For an exit that interrupted an in-flight entry, keep the committed mid-flight opacity instead of jumping back to 1
        if (
          tracked.isExitAnimation &&
          tracked.propValues.before[prop] !== undefined
        ) {
          keyframes[0][prop] = tracked.propValues.before[prop];
        } else {
          keyframes[0][prop] = val;
        }
      }
    }
  }
  if (specialConfig?.to) {
    for (const [prop, val] of Object.entries(specialConfig.to)) {
      if (!geometricProps.includes(prop)) {
        keyframes[1][prop] = val;
      }
    }
  }

  tracked.$fakeVTContents.getAnimations().forEach((a) => a.cancel());
  tracked.$fakeVTContents.animate(keyframes as Keyframe[], {
    duration,
    easing,
    fill: "forwards",
    composite: "replace",
  });
};

const animateContinuingExitContents = (
  tracked: TrackedElementRecord,
  remaining: number,
  easing: string,
): void => {
  const startOpacity = tracked.propValues.before.opacity ?? "1";
  tracked.$fakeVTContents.getAnimations().forEach((a) => a.cancel());
  tracked.$fakeVTContents.animate(
    [{ opacity: startOpacity }, { opacity: "0" }],
    {
      duration: remaining,
      easing,
      fill: "forwards",
      composite: "replace",
    },
  );
};

const trackPseudoAnimation = (anim: Animation): Animation => {
  activePseudoAnimations.add(anim);
  anim.addEventListener(
    "cancel",
    () => {
      activePseudoAnimations.delete(anim);
    },
    { once: true },
  );
  return anim;
};

const isWaapiPseudoAnimation = (anim: Animation): boolean =>
  !(anim instanceof CSSAnimation);

const cancelPseudoWaapiAnimations = (pseudoSelector: string): void => {
  for (const anim of [...activePseudoAnimations]) {
    const effect = anim.effect;
    if (
      effect instanceof KeyframeEffect &&
      effect.target === document.documentElement &&
      effect.pseudoElement === pseudoSelector
    ) {
      anim.cancel();
      activePseudoAnimations.delete(anim);
    }
  }

  document
    .getAnimations()
    .filter((a) => {
      const effect = a.effect;
      return (
        effect instanceof KeyframeEffect &&
        effect.target === document.documentElement &&
        effect.pseudoElement === pseudoSelector &&
        isWaapiPseudoAnimation(a)
      );
    })
    .forEach((a) => a.cancel());
};

const countPseudoWaapiAnimations = (pseudoSelector: string): number =>
  document.getAnimations().filter((a) => {
    const effect = a.effect;
    return (
      effect instanceof KeyframeEffect &&
      effect.target === document.documentElement &&
      effect.pseudoElement === pseudoSelector &&
      isWaapiPseudoAnimation(a)
    );
  }).length;

const cancelAllRetargetPseudoWaapiAnimations = (): void => {
  for (const anim of [...activePseudoAnimations]) {
    anim.cancel();
  }
  activePseudoAnimations.clear();

  document
    .getAnimations()
    .filter((a) => {
      const effect = a.effect;
      if (!(effect instanceof KeyframeEffect)) return false;
      const pseudo = effect.pseudoElement;
      return (
        effect.target === document.documentElement &&
        Boolean(
          pseudo?.startsWith("::view-transition-group(") ||
          pseudo?.startsWith("::view-transition-image-pair("),
        ) &&
        isWaapiPseudoAnimation(a)
      );
    })
    .forEach((a) => a.cancel());
};

const cleanupSingleTracked = (element: HTMLElement): void => {
  const tracked = trackedElements.get(element);
  if (!tracked) return;
  tracked.$fakeVTGroup?.getAnimations().forEach((a) => a.cancel());
  tracked.$fakeVTImagePair?.getAnimations().forEach((a) => a.cancel());
  tracked.$fakeVTContents?.getAnimations().forEach((a) => a.cancel());
  tracked.$fakeVTGroup?.remove();
  tracked.$fakeVTContents?.remove();
  trackedElements.delete(element);
  trackedElementSet.delete(element);
};

const cleanupAllTracked = (): void => {
  cancelAllRetargetPseudoWaapiAnimations();
  for (const element of [...trackedElementSet]) {
    cleanupSingleTracked(element);
  }
  for (const exitingEl of [...activeExitingElements]) {
    cleanupSingleTracked(exitingEl);
  }
  activeExitingElements.clear();
  getInjectedCssElement().textContent = "";
};

const attachFinishedCleanup = (
  t: ViewTransition,
  transitionToken: number,
): void => {
  const onDone = (): void => {
    const wasReplacedByRetarget = activeTransitionToken !== transitionToken;

    if (!wasReplacedByRetarget) {
      cleanupAllTracked();
      if (activeViewTransition === t) {
        activeViewTransition = null;
      }
    }
  };

  t.finished.then(onDone, onDone);
};

const getInjectedCssElement = (): HTMLStyleElement => {
  let $style = document.querySelector<HTMLStyleElement>("#injectedcss");
  if (!$style) {
    $style = document.createElement("style");
    $style.id = "injectedcss";
    document.head.appendChild($style);
  }
  return $style;
};

const kebabToCamel = (str: string): string =>
  str.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());

const camelToKebab = (str: string): string =>
  str.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

const applyAnimations = (
  animations: Animation[],
  target: Element,
  pseudoElement: string | null = null,
): void => {
  animations.forEach((anim) => {
    if (anim.playState === "idle") return;
    const effect = anim.effect;
    if (!(effect instanceof KeyframeEffect)) return;

    const timing = effect.getComputedTiming();
    if (
      anim.playState === "finished" &&
      timing.fill !== "forwards" &&
      timing.fill !== "both"
    ) {
      return;
    }

    const keyframes = effect.getKeyframes();
    const elapsed = typeof anim.currentTime === "number" ? anim.currentTime : 0;
    const rate = anim.playbackRate || 1;
    const baseDelay = typeof timing.delay === "number" ? timing.delay : 0;

    // Encode elapsed progress as a negative delay so Safari Core Animation and Chromium
    // compositors both commit at the exact mid-flight offset from frame 0
    const newAnim = target.animate(keyframes as Keyframe[], {
      duration: timing.duration,
      iterations: timing.iterations,
      easing: timing.easing,
      delay: baseDelay - elapsed / rate,
      direction: timing.direction,
      fill: timing.fill,
      composite: effect.composite,
      pseudoElement: pseudoElement ?? undefined,
    });

    newAnim.playbackRate = anim.playbackRate;

    if (pseudoElement) {
      trackPseudoAnimation(newAnim);
    }

    if (anim.playState === "paused") {
      newAnim.pause();
    } else if (anim.playState === "finished") {
      newAnim.finish();
    }
  });
};
