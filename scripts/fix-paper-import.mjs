// paper.js declares its types under the bare name 'paper/dist/paper-core', so the source imports
// that; but an ES module running in Node (the apps' tests) can only load the file with its
// extension. After tsc, the emitted JavaScript (not the .d.ts) gets the '.js'.
import { readFileSync, writeFileSync } from 'node:fs'

const file = new URL('../dist/geom/boolean.js', import.meta.url)
const code = readFileSync(file, 'utf8')
const fixed = code.replace("from 'paper/dist/paper-core'", "from 'paper/dist/paper-core.js'")
if (fixed === code) throw new Error('fix-paper-import: the paper import was not found in dist/geom/boolean.js')
writeFileSync(file, fixed)
