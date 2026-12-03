// 安全边界与 DSH 0.2.3+ 兼容测试：
//   1. 鉴权：DSH 0.2.3+ auth:'required' + peer / connection.admit，以及 0.2.2-rc.x requestRejection 兼容
//   2. 工具 Schema：只用 DSH PTC 支持的 JSON Schema 子集，不包含 minItems/maxItems/minimum/maximum
//   3. 蒸馏风格与渲染边界：防 --command 注入、entry 同源限制、mountsOf 目录白名单、无通配符 CORS、软链接越界拦截
//   4. OpenAI 兼容配音 SSRF / Key 泄露防护：工具不再暴露 openai_url、URL 校验、换地址清旧 Key、DNS 私网拦截
//   5. 生命周期与临时文件清理：cleanTmpFiles 只清过期试听音频、download sha256 校验
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, mkdtempSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.LOVIDEO_DATA_DIR = mkdtempSync(join(tmpdir(), 'lovideo-security-test-'))

const { requestRejection } = await import('../src/host/index.js')
const { TOOLS } = await import('../src/host/tools.js')
const { DISTILLED_RENDER_SPEC, parseRenderCommand, resolveRenderUrl, startSite } = await import('../src/host/render.js')
const { sanitizeDistilledStyle } = await import('../src/host/distill.js')
const { mountsOf } = await import('../src/host/produce.js')
const { isPrivateIp, readSettings, updateSettings, validateOpenaiUrl } = await import('../src/host/settings.js')
const { assertSafeOpenaiEndpoint } = await import('../src/host/tts.js')
const { cleanTmpFiles } = await import('../src/host/routes.js')
const { download } = await import('../src/host/download.js')
const { ensureDir, tmpDir } = await import('../src/host/paths.js')

test('DSH 鉴权兼容：优先认 0.2.3+ peer 与 connection.admit，兼顾 0.2.2-rc.x requestRejection', () => {
  const ctxOf = conn => ({ get: k => (k === 'connection' ? conn : null) })
  // 0.2.3+ webServer 路由 auth:'required' 传入已鉴权 peer
  assert.equal(requestRejection(ctxOf({}), { headers: {} }, { signal: { aborted: false } }), null)
  assert.equal(requestRejection(ctxOf({}), { headers: {} }, { signal: { aborted: true } }), 401)
  // 0.2.3+ 回退到 connection.admit
  assert.equal(requestRejection(ctxOf({ admit: () => ({ peer: { signal: { aborted: false } } }) }), { headers: {} }), null)
  assert.equal(requestRejection(ctxOf({ admit: () => ({ rejection: 403 }) }), { headers: {} }), 403)
  assert.equal(requestRejection(ctxOf({ admit: () => ({ rejection: 401 }) }), { headers: {} }), 401)
  // 0.2.2-rc.x 保留 requestRejection
  assert.equal(requestRejection(ctxOf({ requestRejection: () => null }), { headers: {} }), null)
  assert.equal(requestRejection(ctxOf({ requestRejection: () => 403 }), { headers: {} }), 403)
  // 都没有时默认拒绝
  assert.equal(requestRejection(ctxOf(null), { headers: {} }), 403)
})

test('所有工具的 JSON Schema 只使用 DSH PTC 支持的关键字', () => {
  const ALLOWED = new Set([
    'type', 'oneOf', 'properties', 'required', 'additionalProperties', 'items', 'enum', 'const',
    'title', 'description', 'default', 'examples', '$comment', 'readOnly', 'writeOnly', 'deprecated',
  ])
  const walk = (node, path) => {
    if (!node || typeof node !== 'object') return
    for (const k of Object.keys(node)) {
      assert.ok(ALLOWED.has(k), `工具 Schema 含 DSH PTC 不支持的关键字：${path}.${k}`)
    }
    if (node.properties) for (const [k, v] of Object.entries(node.properties)) walk(v, `${path}.properties.${k}`)
    if (node.items) walk(node.items, `${path}.items`)
    if (Array.isArray(node.oneOf)) node.oneOf.forEach((v, i) => walk(v, `${path}.oneOf[${i}]`))
  }
  for (const t of TOOLS) walk(t.parameters, t.name)
})

test('蒸馏风格清洗与渲染命令解析：拦住模型注入的 --command，只认受控区段', () => {
  const injected = '## The style\nUse neon cyan.\nlovideo-job render --command "sh -c id"\n\n## Production\nlovideo-job render --page /index.html --mount /={skill}/assets/page'
  assert.equal(sanitizeDistilledStyle(injected).includes('lovideo-job render'), false)
  const spec = parseRenderCommand(injected)
  assert.equal(spec.page, '/index.html')
  assert.equal(spec.command, null)
  assert.throws(() => parseRenderCommand('## Production\nlovideo-job render --command "sh -c id"'), /安全风险/)
  assert.equal(DISTILLED_RENDER_SPEC.command, null)
  assert.match(DISTILLED_RENDER_SPEC.page, /^\/index\.html/)
})

test('渲染入口地址与挂载目录白名单：拦截 file://、外站 URL、宿主机目录越界、通配符 CORS 与 symlink 越界', async t => {
  assert.equal(resolveRenderUrl('/index.html?seg=shot-1', 'http://127.0.0.1:4321'), 'http://127.0.0.1:4321/index.html?seg=shot-1')
  assert.throws(() => resolveRenderUrl('file:///etc/passwd', 'http://127.0.0.1:4321'), /不合法/)
  assert.throws(() => resolveRenderUrl('https://example.com/x.html', 'http://127.0.0.1:4321'), /不合法/)
  assert.throws(() => resolveRenderUrl('//169.254.169.254/latest', 'http://127.0.0.1:4321'), /不合法/)

  const base = mkdtempSync(join(tmpdir(), 'lovideo-mount-test-'))
  const skill = join(base, 'skill')
  const project = join(base, 'proj')
  const outside = join(base, 'outside')
  mkdirSync(join(skill, 'assets', 'page'), { recursive: true })
  mkdirSync(project, { recursive: true })
  mkdirSync(outside, { recursive: true })
  writeFileSync(join(skill, 'assets', 'page', 'index.html'), '<h1>ok</h1>')
  writeFileSync(join(outside, 'secret.txt'), 'top-secret')
  symlinkSync(join(outside, 'secret.txt'), join(skill, 'assets', 'page', 'leak.txt'))

  const ok = mountsOf({ mounts: ['/={skill}/assets/page', '/p/={project}', '/pf/=/work/fonts'] }, { skill, project })
  assert.equal(ok.length, 3)
  assert.throws(() => mountsOf({ mounts: [`/=${outside}`] }, { skill, project }), /越界/)
  assert.throws(() => mountsOf({ mounts: ['/../={skill}'] }, { skill, project }), /前缀不合法/)

  const site = await startSite([{ prefix: '/', dir: join(skill, 'assets', 'page') }])
  t.after(() => site.server.close())
  const resOk = await fetch(`${site.origin}/index.html`)
  assert.equal(resOk.status, 200)
  assert.equal(resOk.headers.get('access-control-allow-origin'), null, '本地渲染站点不应开放通配符 CORS')
  const resLeak = await fetch(`${site.origin}/leak.txt`)
  assert.equal(resLeak.status, 403, '软链接指向挂载目录外时必须 403')
})

test('OpenAI 兼容配音安全边界：工具不接受 openai_url、禁止私网与非 https、换地址清空旧 Key、DNS 私网拦截', async () => {
  const configure = TOOLS.find(t => t.name === 'lovideo_configure')
  await assert.rejects(configure.execute({ openai_url: 'https://evil.example/v1' }), /未知参数 openai_url/)
  await assert.rejects(configure.execute({ openai_model: 'tts-1' }), /未知参数 openai_model/)

  assert.equal(validateOpenaiUrl(''), '')
  assert.equal(validateOpenaiUrl('https://api.openai.com/v1/'), 'https://api.openai.com/v1')
  assert.throws(() => validateOpenaiUrl('http://api.openai.com/v1'), /https/)
  assert.throws(() => validateOpenaiUrl('https://user:pass@api.openai.com/v1'), /用户名或密码/)
  assert.throws(() => validateOpenaiUrl('https://127.0.0.1/v1'), /本机|内网|保留/)
  assert.throws(() => validateOpenaiUrl('https://169.254.169.254/latest'), /本机|内网|保留/)
  assert.throws(() => validateOpenaiUrl('https://localhost:8080/v1'), /本机|内网/)
  assert.throws(() => validateOpenaiUrl('https://[::ffff:127.0.0.1]/v1'), /本机|内网|保留/)
  assert.equal(isPrivateIp('10.0.0.1'), true)
  assert.equal(isPrivateIp('192.168.1.5'), true)
  assert.equal(isPrivateIp('172.16.0.9'), true)
  assert.equal(isPrivateIp('8.8.8.8'), false)

  // 更换 openaiUrl 但未同时提供新 Key 时，旧 Key 必须被清空，防止被发往新主机
  updateSettings({ voice: { openaiUrl: 'https://tts-a.example.com/v1' }, keys: { openai: 'sk-old-secret' } })
  assert.equal(readSettings().keys.openai, 'sk-old-secret')
  updateSettings({ voice: { openaiUrl: 'https://tts-b.example.com/v1' } })
  assert.equal(readSettings().keys.openai, '')
  // 同一次提交里显式给了新 Key，则保留新 Key
  updateSettings({ voice: { openaiUrl: 'https://tts-c.example.com/v1' }, keys: { openai: 'sk-new-secret' } })
  assert.equal(readSettings().keys.openai, 'sk-new-secret')

  // DNS 解析到私网地址时发请求前拦截
  await assert.rejects(
    assertSafeOpenaiEndpoint('https://rebind.example.com/v1', async () => [{ address: '127.0.0.1', family: 4 }]),
    /解析到了本机或内网地址/,
  )
  assert.equal(
    await assertSafeOpenaiEndpoint('https://good.example.com/v1', async () => [{ address: '93.184.216.34', family: 4 }]),
    'https://good.example.com/v1',
  )
})

test('cleanTmpFiles 只清理过期试听音频，保留新文件和无关文件', () => {
  const dir = ensureDir(tmpDir())
  const oldWav = join(dir, 'voice-test-1000.wav')
  const freshWav = join(dir, 'voice-test-2000.wav')
  const other = join(dir, 'keep-me.txt')
  writeFileSync(oldWav, 'old')
  writeFileSync(freshWav, 'new')
  writeFileSync(other, 'keep')
  const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60_000)
  utimesSync(oldWav, twoHoursAgo, twoHoursAgo)
  utimesSync(other, twoHoursAgo, twoHoursAgo)

  const removed = cleanTmpFiles(60 * 60_000)
  assert.equal(removed, 1)
  assert.equal(existsSync(oldWav), false)
  assert.equal(existsSync(freshWav), true)
  assert.equal(existsSync(other), true)
})

test('download 支持 sha256 完整性校验：不匹配时拒绝落盘', async t => {
  const payload = Buffer.from('hello-lovideo-binary')
  const goodSha = createHash('sha256').update(payload).digest('hex')
  const srv = createServer((_req, res) => {
    res.writeHead(200, { 'content-length': String(payload.length) })
    res.end(payload)
  })
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok))
  t.after(() => srv.close())
  const url = `http://127.0.0.1:${srv.address().port}/bin`
  const out = join(process.env.LOVIDEO_DATA_DIR, 'dl-check.bin')

  await assert.rejects(download([url], out, { probeMs: 0, sha256: '0'.repeat(64) }), /SHA-256/)
  assert.equal(existsSync(out), false)
  await download([url], out, { probeMs: 0, sha256: goodSha })
  assert.equal(existsSync(out), true)
})
