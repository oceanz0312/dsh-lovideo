// 登录确认页地址：带上来源标记（网站据此记下新用户来自 DeepSeek Harness 插件），桌面版另加 app=desktop。
import { test } from 'node:test'
import assert from 'node:assert/strict'

// api.js 在页面里跑，顶层用到 location；在 node 里补一个，换协议即可模拟桌面版和网页版
globalThis.location = new URL('https://example.test/')
const { loginUrl } = await import('../src/client/api.js')

const base = 'https://lovideo.ai/device?user_code=ABCD-EFGH'

test('网页版：带 utm 来源标记，不带 app=desktop', () => {
  globalThis.location = new URL('https://example.test/')
  const u = new URL(loginUrl(base))
  assert.equal(u.searchParams.get('user_code'), 'ABCD-EFGH')
  assert.equal(u.searchParams.get('utm_source'), 'deepseek')
  assert.equal(u.searchParams.get('utm_medium'), 'plugin')
  assert.equal(u.searchParams.get('utm_campaign'), 'dsh-lovideo')
  assert.equal(u.searchParams.has('app'), false)
})

test('桌面版：除了 utm 来源标记，再加 app=desktop', () => {
  globalThis.location = new URL('dsh-app://host/')
  const u = new URL(loginUrl(base))
  assert.equal(u.searchParams.get('utm_source'), 'deepseek')
  assert.equal(u.searchParams.get('app'), 'desktop')
  assert.equal(u.searchParams.get('user_code'), 'ABCD-EFGH')
})

test('没有地址时原样返回', () => {
  assert.equal(loginUrl(''), '')
  assert.equal(loginUrl(undefined), undefined)
})
