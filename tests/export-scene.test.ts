import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Scene } from '@/engine/scene'
import { northgateInput } from './fixtures'

const root = resolve(import.meta.dirname, '..')
const run = (...args: string[]) => execFileSync('node', ['--import', 'tsx', 'tools/export-scene.ts', ...args], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

describe('scene export', () => {
  const dir = mkdtempSync(join(tmpdir(), 'scene-')), env = join(dir, 'env.json'), out = join(dir, 'scene.json')
  it('writes a scene the renderer can read', () => {
    writeFileSync(env, JSON.stringify(northgateInput))
    expect(run(env, out)).toMatch(/2 sites/)
    const scene = JSON.parse(readFileSync(out, 'utf8')) as Scene
    expect(scene).toMatchObject({ version: 1, name: 'Northgate Distribution' })
    expect(scene.devices).toHaveLength(12)
  }, 20_000)
  it('explains a file it cannot use', () => {
    writeFileSync(env, '{"schema":1}')
    expect(() => run(env, out)).toThrow(/not an environment file/)
    expect(() => run()).toThrow(/Usage/)
  }, 20_000)
})
