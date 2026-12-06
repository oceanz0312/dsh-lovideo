// 用户的图用来做片：分镜里查路径和格式、收进作品的 input/、开拍时放进这一镜的目录；换了图那一镜要重画
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.LOVIDEO_DATA_DIR = mkdtempSync(join(tmpdir(), 'lovideo-media-'))
const { sceneMedia, importMedia, placeMedia, MEDIA_PER_SCENE } = await import('../src/host/media.js')
const { sceneSig } = await import('../src/host/produce.js')

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a5f6e1d50000000049454e44ae426082', 'hex')

test('分镜里的图：只收存在的图片文件，名字带内容指纹，同一张只算一次', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lovideo-pics-'))
  const a = join(dir, '门店 照片.PNG')
  const b = join(dir, 'other.png')
  writeFileSync(a, PNG)
  writeFileSync(b, Buffer.concat([PNG, Buffer.from('x')]))
  writeFileSync(join(dir, 'notes.txt'), 'hi')
  const ok = sceneMedia([a, b, a], '第 1 镜')
  assert.deepEqual(ok.problems, [])
  assert.equal(ok.media.length, 2)
  assert.match(ok.media[0].file, /^门店_照片-[0-9a-f]{8}\.png$/)
  assert.notEqual(ok.media[0].file.split('-').pop(), ok.media[1].file.split('-').pop())
  const bad = sceneMedia(['relative.png', join(dir, 'missing.png'), join(dir, 'notes.txt')], '第 2 镜')
  assert.equal(bad.media.length, 0)
  assert.equal(bad.problems.length, 3)
  assert.match(bad.problems[2], /不是图片/)
  const many = sceneMedia(Array.from({ length: MEDIA_PER_SCENE + 1 }, () => a), '第 3 镜')
  assert.match(many.problems[0], /最多/)
  assert.equal(sceneMedia(undefined, '第 4 镜').media.length, 0)

  // 收进作品的 input/，再放进这一镜的目录（片段引擎类风格是 segments/<段>/）
  const work = mkdtempSync(join(tmpdir(), 'lovideo-work-'))
  importMedia(work, ok.media)
  assert.ok(existsSync(join(work, 'input', ok.media[0].file)))
  const segDir = join(work, 'proj', 'segments', 'shot-1')
  mkdirSync(segDir, { recursive: true })
  const placed = placeMedia(work, segDir, [...ok.media.map(m => ({ file: m.file })), { file: 'gone.png' }])
  assert.deepEqual(placed, ok.media.map(m => m.file))
  assert.deepEqual(readFileSync(join(segDir, ok.media[0].file)), PNG)
})

test('一镜换了图，内容指纹跟着变（不会沿用旧画面）', () => {
  const base = { title: '开场', description: '满屏照片', narration: '这是我们的店。', copy: {} }
  assert.equal(sceneSig(base), sceneSig({ ...base, media: [] }))
  assert.notEqual(sceneSig({ ...base, media: [{ file: 'a-11111111.png' }] }), sceneSig({ ...base, media: [{ file: 'a-22222222.png' }] }))
})
