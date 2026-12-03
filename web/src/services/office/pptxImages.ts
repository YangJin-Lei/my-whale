import { loadFile } from '../chat/db.js'
import type { SlideDeck, SlideImageItem } from './types.js'
import { escapeXml } from './xml.js'

export type ResolvedSlideImage = {
  bytes: Uint8Array
  ext: 'png' | 'jpeg'
  mime: string
}

export const getSlideImageCacheKey = (img: SlideImageItem): string => {
  if (img.fileId) {
    return `file:${img.fileId}`
  }
  if (img.dataUrl) {
    return `data:${img.dataUrl.slice(0, 64)}:${img.dataUrl.length}`
  }
  return ''
}

const detectImageExt = (
  bytes: Uint8Array,
  mimeHint: string
): { ext: 'png' | 'jpeg'; mime: string } | null => {
  const m = mimeHint.toLowerCase()
  if (
    m === 'image/png' ||
    (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47)
  ) {
    return { ext: 'png', mime: 'image/png' }
  }
  if (m === 'image/jpeg' || m === 'image/jpg' || (bytes[0] === 0xff && bytes[1] === 0xd8)) {
    return { ext: 'jpeg', mime: 'image/jpeg' }
  }
  return null
}

const parseDataUrlBytes = (dataUrl: string): { bytes: Uint8Array; mime: string } | null => {
  const match = dataUrl.match(/^data:(image\/[a-z0-9.+-]+);base64,([a-z0-9+/=\s]+)$/i)
  if (!match) {
    return null
  }
  const mime = match[1].toLowerCase()
  const base64 = match[2].replace(/\s+/g, '')
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i)
  }
  return { bytes, mime }
}

const transcodeBlobToPng = async (blob: Blob): Promise<ResolvedSlideImage | null> => {
  if (typeof document === 'undefined') {
    return null
  }
  const objectUrl = URL.createObjectURL(blob)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('image decode failed'))
      el.src = objectUrl
    })
    const width = Math.max(1, img.naturalWidth || img.width)
    const height = Math.max(1, img.naturalHeight || img.height)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      return null
    }
    ctx.drawImage(img, 0, 0, width, height)
    const pngBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!pngBlob) {
      return null
    }
    return {
      bytes: new Uint8Array(await pngBlob.arrayBuffer()),
      ext: 'png',
      mime: 'image/png',
    }
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

const resolveSingleImage = async (img: SlideImageItem): Promise<ResolvedSlideImage | null> => {
  if (img.fileId) {
    const blob = await loadFile(img.fileId).catch(() => undefined)
    if (!blob) {
      return null
    }
    const bytes = new Uint8Array(await blob.arrayBuffer())
    const direct = detectImageExt(bytes, blob.type)
    if (direct) {
      return { bytes, ...direct }
    }
    return await transcodeBlobToPng(blob)
  }

  if (img.dataUrl) {
    const parsed = parseDataUrlBytes(img.dataUrl)
    if (!parsed) {
      return null
    }
    const direct = detectImageExt(parsed.bytes, parsed.mime)
    if (direct) {
      return { bytes: parsed.bytes, ...direct }
    }
    if (typeof Blob !== 'undefined') {
      return await transcodeBlobToPng(
        new Blob([Uint8Array.from(parsed.bytes)], { type: parsed.mime })
      )
    }
  }

  return null
}

/** 异步提取演示文稿引用的会话图片与 DataURL 图片为可嵌入 PPTX 的 PNG/JPEG 字节 */
export const resolveDeckImageAssets = async (
  deck: SlideDeck
): Promise<Record<string, ResolvedSlideImage>> => {
  const out: Record<string, ResolvedSlideImage> = {}
  for (const slide of deck.slides) {
    for (const img of slide.images ?? []) {
      const key = getSlideImageCacheKey(img)
      if (!key || Object.hasOwn(out, key)) {
        continue
      }
      const resolved = await resolveSingleImage(img)
      if (resolved) {
        out[key] = resolved
      }
    }
  }
  return out
}

export const buildPptxPicShape = ({
  id,
  name,
  rId,
  x,
  y,
  w,
  h,
}: {
  id: number
  name: string
  rId: string
  x: number
  y: number
  w: number
  h: number
}): string => `<p:pic>
  <p:nvPicPr>
    <p:cNvPr id="${id}" name="${escapeXml(name)}"/>
    <p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr>
    <p:nvPr/>
  </p:nvPicPr>
  <p:blipFill>
    <a:blip r:embed="${escapeXml(rId)}"/>
    <a:stretch><a:fillRect/></a:stretch>
  </p:blipFill>
  <p:spPr>
    <a:xfrm><a:off x="${Math.round(x)}" y="${Math.round(y)}"/><a:ext cx="${Math.round(w)}" cy="${Math.round(h)}"/></a:xfrm>
    <a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val 3500"/></a:avLst></a:prstGeom>
  </p:spPr>
</p:pic>`
