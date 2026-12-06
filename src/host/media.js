// 用户自己的图（拖进对话的照片、截图）用来做片：和网站一样，分镜每一镜带 media，
// 文件收进作品的 input/（网站沙箱的 /work/input/），开拍时再放进这一镜的目录，
// 风格的 SKILL.md 让模型用相对路径引用「放在 spec.json 旁边的图」。模型只能写文字文件，所以图由插件放。
import { copyFileSync, existsSync, readFileSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { basename, extname, isAbsolute, join } from 'node:path'
import { ensureDir } from './paths.js'

export const MEDIA_EXT = /^\.(png|jpe?g|webp|gif)$/i
export const MEDIA_PER_SCENE = 12
export const MEDIA_MAX_BYTES = 30 * 1024 * 1024

/** 文件名只留安全的字符（中文、字母、数字、点、横线），再加上内容指纹：内容变了名字就变，没改的镜头才能放心沿用 */
function mediaName(src, buf) {
  const ext = extname(src).toLowerCase().replace('.jpeg', '.jpg')
  const stem = basename(src, extname(src)).replace(/[^\w.\-一-鿿]+/g, '_').replace(/^[._-]+|[._-]+$/g, '').slice(0, 40) || 'image'
  return `${stem}-${createHash('sha256').update(buf).digest('hex').slice(0, 8)}${ext}`
}

/**
 * 检查分镜里一镜的 media（用户附件的绝对路径），返回 { media: [{file, src}], problems: [] }。
 * 只收用户自己的图片；路径不对、不是图、太大都退回给导演。
 */
export function sceneMedia(paths, label) {
  const media = []
  const problems = []
  const list = (Array.isArray(paths) ? paths : []).map(p => String(p || '').trim()).filter(Boolean)
  if (list.length > MEDIA_PER_SCENE) problems.push(`${label}的 media 最多 ${MEDIA_PER_SCENE} 张`)
  for (const src of list.slice(0, MEDIA_PER_SCENE)) {
    if (!isAbsolute(src) || !existsSync(src) || !statSync(src).isFile()) {
      problems.push(`${label}的 media「${src}」不是一个存在的文件：要填用户拖进对话的附件的绝对路径`)
      continue
    }
    if (!MEDIA_EXT.test(extname(src))) {
      problems.push(`${label}的 media「${basename(src)}」不是图片：只能放 png、jpg、webp、gif`)
      continue
    }
    if (statSync(src).size > MEDIA_MAX_BYTES) {
      problems.push(`${label}的 media「${basename(src)}」超过 30 MB`)
      continue
    }
    const file = mediaName(src, readFileSync(src))
    if (!media.some(m => m.file === file)) media.push({ file, src })
  }
  return { media, problems }
}

/** 把分镜里的图收进作品的 input/（同名即同内容，已有就不再拷） */
export function importMedia(dir, media) {
  const input = ensureDir(join(dir, 'input'))
  for (const m of media) {
    const dest = join(input, m.file)
    if (!existsSync(dest)) copyFileSync(m.src, dest)
  }
}

/** 开拍时把这一镜的图放进它的目录（风格按相对路径引用）；作品里缺的跳过，返回放好的文件名 */
export function placeMedia(dir, segDir, media) {
  const placed = []
  for (const m of media || []) {
    const from = join(dir, 'input', m.file)
    if (!existsSync(from)) continue
    const dest = join(ensureDir(segDir), m.file)
    if (!existsSync(dest)) copyFileSync(from, dest)
    placed.push(m.file)
  }
  return placed
}
