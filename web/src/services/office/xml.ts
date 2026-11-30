import { strToU8, zipSync } from 'fflate'

/** 清除 XML 1.0 禁止的控制字符与非字符，防止 Office 打开报错 */
export const sanitizeXmlText = (text: string): string => {
  let out = ''
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i)
    const valid =
      code === 0x09 ||
      code === 0x0a ||
      code === 0x0d ||
      (code >= 0x20 && code <= 0xd7ff) ||
      (code >= 0xe000 && code <= 0xfffd)
    if (valid) {
      out += text[i]
    }
  }
  return out
}

export const escapeXml = (text: string): string =>
  sanitizeXmlText(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')

export const sanitizeFilename = (raw: string, fallback: string): string => {
  const cleaned = raw
    .replace(/[\\/:*?"<>|\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
  return cleaned || fallback
}

export const packZipEntries = (entries: Record<string, string | Uint8Array>): Uint8Array => {
  const mapped: Record<string, Uint8Array> = {}
  for (const [path, data] of Object.entries(entries)) {
    mapped[path] = typeof data === 'string' ? strToU8(data) : data
  }
  return zipSync(mapped, { level: 6 })
}

export const isoNow = (): string => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
