/**
 * Copyright 2026 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

export type SupportsData = {
  sameDocument: boolean;
  types: boolean;
  crossDocument: boolean;
  elementScoped: boolean;
  activeViewTransition: boolean;
};

export type SupportsMatrix = {
  [key: string]: SupportsData;
};

export const expectedResults: SupportsMatrix = {
  "chromium-161": {
    sameDocument: true,
    types: true,
    crossDocument: true,
    elementScoped: true,
    activeViewTransition: true,
  },
  "firefox-162": {
    sameDocument: true,
    types: true,
    crossDocument: true,
    elementScoped: false,
    activeViewTransition: true,
  },
  "webkit-27": {
    sameDocument: true,
    types: true,
    crossDocument: true,
    elementScoped: false,
    activeViewTransition: true,
  },
  "chromium-140": {
    sameDocument: true,
    types: true,
    crossDocument: true,
    elementScoped: false,
    activeViewTransition: false,
  },
  "webkit-18": {
    sameDocument: true,
    types: true,
    crossDocument: true,
    elementScoped: false,
    activeViewTransition: false,
  },
  "firefox-146": {
    sameDocument: true,
    types: false,
    crossDocument: false,
    elementScoped: false,
    activeViewTransition: false,
  },
  "firefox-142": {
    sameDocument: false,
    types: false,
    crossDocument: false,
    elementScoped: false,
    activeViewTransition: false,
  },
};
