# vector-core

The editing core shared by two browser apps: paths, nodes, alignment, boolean operations, offset,
text to outlines, SVG path data, undo history and keyboard shortcuts kept as JSON. Plain TypeScript
with no UI framework, so each app keeps its own interface and calls the same geometry. Only `svgPath`
reads SVG elements that an app has already parsed; nothing else touches the DOM.

Lengths are millimetres, X right, Y up. An app that works with Y down converts at its edge.

## Install

From a consuming app, pinned to a commit:

```sh
npm install github:ril3y/vector-core#<commit>
```

npm builds `dist/` on install (`prepare`). Node 20 or later.

## What is in it

| Import | What it does |
|---|---|
| `vector-core` | Everything below except boolean and text, in one import with no dependencies |
| `vector-core/types` | `Pt`, `Seg`, `VPath`, `Matrix`, `Box`, `FillRule`, `ShapeSpec`, `TextSpec` |
| `vector-core/matrix` | 2D affine matrices: translate, scale, rotate, invert, decompose |
| `vector-core/bounds` | Boxes around points and outlines, curves included |
| `vector-core/geom/nodes` | Node editing: move, insert, delete, smooth or corner, handles |
| `vector-core/geom/flatten` | Curves to polylines within a tolerance |
| `vector-core/geom/smooth` | Smoothing outlines |
| `vector-core/geom/corners` | Corners of outlines, sharp or rounded: find them and set their radius |
| `vector-core/geom/order` | Path order: inner shapes first, nearest next |
| `vector-core/geom/primitives` | Rectangles, ellipses, polygons, stars and lines from their measurements |
| `vector-core/geom/align` | Align and distribute boxes, on each other or on a field |
| `vector-core/geom/array` | Grid and circular arrays |
| `vector-core/geom/snap` | Grid snapping for points and moves |
| `vector-core/geom/boolean` | Unite, subtract, intersect, exclude and weld, with paper.js |
| `vector-core/geom/offset` | Grow or shrink closed outlines by a distance, with clipper2-ts |
| `vector-core/text` | Text to outlines with opentype.js: capital height, lines, alignment, spacing, weld |
| `vector-core/svgPath` | SVG path data, basic shapes, transforms and lengths to outlines |
| `vector-core/history` | Undo and redo with merging of quick repeated changes |
| `vector-core/keymap` | Keyboard shortcuts as JSON, with user overrides |

`geom/boolean`, `geom/offset` and `text` load paper.js, clipper2-ts and opentype.js, so they are not
in the root import. An app that never welds, offsets or sets type does not load them.

## Offset

```ts
import { offset, strokeOutline } from 'vector-core/geom/offset'

const border = offset(artwork, 2)                      // 2 mm bigger all round, corners rounded
const inset = offset(artwork, -0.5, { join: 'miter' }) // 0.5 mm smaller, corners kept sharp
const tidy = offset(offset(artwork, -0.3), 0.3)        // drops anything thinner than 0.6 mm
const band = strokeOutline(artwork, 0.7)               // what a 0.7 mm wide line along it covers, as closed outlines
```

The outlines are taken together as one shape, so shapes that grow into each other merge and holes
narrow as the shape grows. Curves are flattened: the result is straight segments within `tolMm`
(0.01 mm unless given) of the true offset. Open paths are handed back unchanged.

## Corners

```ts
import { findCorners, mostRadius, setCorners } from 'vector-core/geom/corners'

const { corners } = findCorners(outline)        // each with where its sides meet, its radius (0 when sharp) and its nodes
const round = setCorners(outline, 3).path       // every corner an arc of 3 mm touching both its sides
const one = setCorners(round, 5, [0]).path      // only the first corner, 5 mm
const back = setCorners(one, 0).path            // sharp again: the outline it started from
const most = mostRadius(outline, [0, 2])        // the largest the first and third can have together
```

A corner is where two straight sides meet; a rounded one is an arc that runs on from both, so a radius can be set,
changed and taken away again. Where a side is too short, the corners at its ends share it and it keeps a hundredth
of a millimetre (`KEEP_MM`); the counts say how many came out smaller than asked. Corners not asked for are written
as they were, a bend of under a degree is no corner, and where a curve meets a side nothing is changed, only counted.
Radii are in the outline's own space, so to have one true on a page, give it the outline as it is there.

## Keyboard shortcuts as data

An app ships its shortcuts as a JSON map from its own action ids to keys. A user's overrides use
the same shape: a key or a list of keys replaces the default, `null` unbinds the action, and an
action left out keeps its default.

```ts
import { comboOf, parseKeymap, resolveKeymap } from 'vector-core/keymap'
import defaults from './keymap.json'

const keymap = resolveKeymap(defaults, parseKeymap(savedOverrides), { reserved: ['Escape'] })
keymap.problems           // ['V was select; now pen', 'teleport: no such action', ...]

addEventListener('keydown', (e) => {
  const combo = comboOf(e)              // 'Mod+Shift+G'; null while an input method composes
  const action = combo && keymap.actionFor(combo)
  if (action) run(action)
})
```

Combos list their modifiers in the order `Mod+Shift+Alt`, then one key. `Mod` is Cmd on a Mac and
Ctrl elsewhere, and Backspace counts as Delete. Whether keys reach the editor at all, for example
not while typing in a field and Escape first, stays with the app.

## Develop

```sh
npm install
npm test          # vitest
npm run typecheck
npm run build     # dist/ with .d.ts
```

The text and boolean tests use DejaVu Sans Bold (`src/fixtures`, Bitstream Vera licence, see
`src/fixtures/DejaVu-LICENSE.txt`).

## Licence

MIT, see `LICENSE`.
