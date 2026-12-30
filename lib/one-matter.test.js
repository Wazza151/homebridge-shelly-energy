// The Matter reader uses one copy of matter.js, also when npm has put a second one inside @project-chip/matter.js.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { it } from 'vitest'

const HOOK = path.join(path.dirname(fileURLToPath(import.meta.url)), 'one-matter.js')

it('takes every part of matter.js from beside the plugin', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'he-om-'))
  const pkg = (at, name, code) => {
    const to = path.join(dir, at, 'node_modules', name)
    fs.mkdirSync(to, { recursive: true })
    fs.writeFileSync(path.join(to, 'package.json'), JSON.stringify({ name, type: 'module', exports: './index.js' }))
    fs.writeFileSync(path.join(to, 'index.js'), code)
  }
  // as npm lays them out when Homebridge has another version
  pkg('.', '@matter/general', 'export const copy = \'Homebridge\'')
  pkg('.', '@project-chip/matter.js', 'export { copy } from \'@matter/general\'')
  pkg('node_modules/@project-chip/matter.js', '@matter/general', 'export const copy = \'second\'')
  pkg('node_modules/plugin', '@matter/general', 'export const copy = \'plugin\'')
  pkg('node_modules/plugin', '@matter/main', 'export { copy } from \'@matter/general\'')
  const run = (hook) => {
    const file = path.join(dir, 'node_modules/plugin/run.mjs')
    fs.writeFileSync(file, `${hook
      ? `import { oneMatter } from ${JSON.stringify(pathToFileURL(HOOK).href)}\noneMatter(import.meta.url)\n`
      : ''}const a = await import('@matter/main')\nconst b = await import('@project-chip/matter.js')\nconsole.log(a.copy, b.copy)`)
    return execFileSync(process.execPath, [file], { encoding: 'utf8' }).trim()
  }
  assert.equal(run(false), 'plugin second')
  assert.equal(run(true), 'plugin plugin')
  fs.rmSync(dir, { recursive: true, force: true })
})
