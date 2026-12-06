import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.LOVIDEO_DATA_DIR = mkdtempSync(join(tmpdir(), 'lovideo-preview-test-'))
const { cachedPreview, previewDir, previewKey, prunePreviews } = await import('../src/host/previewcache.js')

const fake = calls => async out => {
  calls.push(out)
  await new Promise(r => setTimeout(r, 20))
  writeFileSync(out, 'RIFF')
}

test('同一段试听只生成一次，第二次直接给缓存', async () => {
  const calls = []
  const input = { kind: 'local-voice', model: 'kokoro', lang: 'zh', voice: 'yunjian', text: '你好' }
  const a = await cachedPreview(input, fake(calls))
  assert.equal(a.cached, false)
  assert.ok(existsSync(a.file))
  assert.match(a.url, /^tmp\/previews\/[0-9a-f]{32}\.wav$/)
  const b = await cachedPreview(input, fake(calls))
  assert.equal(b.cached, true)
  assert.equal(b.file, a.file)
  assert.equal(calls.length, 1)
})

test('换了声音就是另一段；同时点两次只生成一次', async () => {
  const calls = []
  const input = { kind: 'local-voice', model: 'kokoro', lang: 'zh', voice: 'xiaoxiao', text: '你好' }
  const [a, b] = await Promise.all([cachedPreview(input, fake(calls)), cachedPreview(input, fake(calls))])
  assert.equal(a.file, b.file)
  assert.equal(calls.length, 1)
  assert.notEqual(previewKey(input), previewKey({ ...input, voice: 'yunjian' }))
})

test('生成失败不留文件，下次再点会重新生成', async () => {
  const input = { kind: 'voice-test', text: '失败' }
  await assert.rejects(cachedPreview(input, async () => { throw new Error('模型没装好') }), /模型没装好/)
  assert.ok(!readdirSync(previewDir()).some(n => n.startsWith(previewKey(input))))
  const calls = []
  const r = await cachedPreview(input, fake(calls))
  assert.equal(r.cached, false)
  assert.equal(calls.length, 1)
})

test('超过上限删最久没听过的', async () => {
  const dir = previewDir()
  for (const name of readdirSync(dir)) utimesSync(join(dir, name), new Date(2000, 0, 1), new Date(2000, 0, 1))
  const calls = []
  const fresh = await cachedPreview({ kind: 'voice-test', text: '最新' }, fake(calls))
  const before = readdirSync(dir).length
  assert.ok(before > 1)
  prunePreviews(1)
  assert.deepEqual(readdirSync(dir), [fresh.file.split('/').pop()])
})
