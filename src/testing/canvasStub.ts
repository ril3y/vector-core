// jsdom has no canvas. paper only needs getContext to exist, so return null and keep tests quiet.
// Import this first in a test file that starts with `// @vitest-environment jsdom`.
if (typeof HTMLCanvasElement !== 'undefined') {
  HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext
}

export {}
