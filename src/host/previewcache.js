import { createHash } from 'node:crypto'
import { existsSync, readdirSync, renameSync, rmSync, statSync, utimesSync } from 'node:fs'
import { join } from 'node:path'
import { ensureDir, tmpDir } from './paths.js'

// 试听缓存：同样的输入（哪家服务或哪个本机模型、哪个声音、什么语言、念哪句话、配乐提示）
// 出来的就是同一段试听。生成过一次就存下来，下次点试听直接给这个文件，
// 不用再等本机模型十几秒，云服务也不再花一次额度。
// 文件放在 tmp/previews/（tmp 的定时清理只删 tmp 根目录下带时间戳的临时文件，不碰这里），
// 最多留 MAX_PREVIEWS 个，超了删最久没听过的。

export const MAX_PREVIEWS = 300
export const previewDir = () => join(tmpDir(), 'previews')

// 同一段正在生成时又点了一次：等同一个结果，不重复生成
const pending = new Map()

/** 输入的指纹；input 里各项的顺序要固定（同样的内容同样的写法） */
export function previewKey(input) {
  return createHash('sha256').update(JSON.stringify(input)).digest('hex').slice(0, 32)
}

/**
 * 有缓存就直接给，没有就用 make(out) 生成到一个临时文件，成功后再换成正式文件名
 * （失败或做到一半不会留下坏文件）。返回 { file, url, cached }，url 是接口能取的 tmp/ 路径。
 */
export async function cachedPreview(input, make) {
  const name = `${previewKey(input)}.wav`
  const dir = ensureDir(previewDir())
  const file = join(dir, name)
  const result = cached => ({ file, url: `tmp/previews/${name}`, cached })
  if (existsSync(file)) {
    touch(file)
    return result(true)
  }
  if (pending.has(name)) return pending.get(name)
  const job = (async () => {
    // 扩展名保留 .wav：生成工具按扩展名决定格式
    const part = join(dir, `${name.slice(0, -4)}.part-${process.pid}-${Date.now()}.wav`)
    try {
      await make(part)
      renameSync(part, file)
    } finally {
      rmSync(part, { force: true })
    }
    prunePreviews()
    return result(false)
  })().finally(() => pending.delete(name))
  pending.set(name, job)
  return job
}

/** 听过就更新时间，清理时按它判断谁最久没听 */
function touch(file) {
  try {
    const now = new Date()
    utimesSync(file, now, now)
  } catch {
    // 改不了时间也不影响试听
  }
}

/** 超过 max 个就删最久没听过的；也顺手删掉上次异常退出留下的半成品 */
export function prunePreviews(max = MAX_PREVIEWS) {
  const dir = previewDir()
  if (!existsSync(dir)) return 0
  let removed = 0
  const files = []
  for (const name of readdirSync(dir)) {
    const file = join(dir, name)
    try {
      const at = statSync(file).mtimeMs
      if (name.includes('.part-')) {
        // 正在生成的半成品不删，一小时前的才算残留
        if (Date.now() - at > 60 * 60_000) {
          rmSync(file, { force: true })
          removed++
        }
        continue
      }
      files.push({ file, at })
    } catch {
      // 文件刚被删掉时忽略
    }
  }
  files.sort((a, b) => b.at - a.at)
  for (const { file } of files.slice(max)) {
    rmSync(file, { force: true })
    removed++
  }
  return removed
}
