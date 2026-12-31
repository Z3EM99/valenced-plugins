// Builds the shipped index.js the way the Valenced plugin CLI does it: the
// module source becomes one IIFE whose completion value is the exports object,
// with no export statement anywhere (the client evaluates the script as a
// function body, so a top-level export is a syntax error).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = dirname(fileURLToPath(import.meta.url))

const SRC = join(ROOT, 'js', 'index.ts')
const OUT = join(ROOT, 'build', 'js', 'index.js')

const source = readFileSync(SRC, 'utf8')
const lines = source.split('\n')
const exportIndex = lines.findIndex(line => line.startsWith('export default '))
if (exportIndex === -1) throw new Error('no export default in the source')

const expression = lines[exportIndex].slice('export default '.length).replace(/;\s*$/, '')
const body = lines.slice(0, exportIndex).join('\n')

const out = `(function(e){Object.defineProperty(e,Symbol.toStringTag,{value:\`Module\`});
${body}
e.default=${expression};
return e})({});`

mkdirSync(join(ROOT, 'build', 'js'), { recursive: true })
writeFileSync(OUT, out, 'utf8')
console.log('built', OUT, out.length, 'bytes')
