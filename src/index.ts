/**
 * vector-core: the light, dependency-free part in one import. The modules that load a library are
 * imported on their own so nothing else pays for them:
 *   vector-core/geom/boolean  (paper.js)
 *   vector-core/geom/offset   (clipper2-ts)
 *   vector-core/text          (opentype.js, and boolean for welding)
 * Every module is also importable by its own path, e.g. vector-core/geom/nodes.
 */
export * from './types.js'
export * from './matrix.js'
export * from './bounds.js'
export * from './geom/flatten.js'
export * from './geom/nodes.js'
export * from './geom/order.js'
export * from './geom/primitives.js'
export * from './geom/smooth.js'
export * from './geom/corners.js'
export * from './geom/align.js'
export * from './geom/array.js'
export * from './geom/snap.js'
export * from './svgPath.js'
export * from './pathData.js'
export * from './history.js'
export * from './keymap.js'
