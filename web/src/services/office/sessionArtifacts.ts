import type { Code, Node } from 'mdast'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { getVisibleMessages } from '../chat/branches.js'
import type { AssistantMessage, Session } from '../chat/types.js'
import { extractDocTitleFromMarkdown } from './docxGenerator.js'
import { markdownToSlideDeck, normalizeSlideDeck } from './pptxGenerator.js'
import type { SessionOfficeArtifact, SlideDeck } from './types.js'
import { parseWorkbookFromCodeBlock } from './xlsxGenerator.js'

const messageArtifactCache = new WeakMap<AssistantMessage, SessionOfficeArtifact[]>()

const OFFICE_BLOCK_HINT_RE = /pptx-deck|word-doc|excel-book/i

/** 计算稳定内容指纹，用于去重同一会话内由卡片或消息产生的相同文档 */
export const hashOfficeSource = (kind: 'ppt' | 'word' | 'excel', code: string): string => {
  const trimmed = code.trim()
  let hash = 0x811c9dc5
  for (let i = 0; i < trimmed.length; i += 1) {
    hash ^= trimmed.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  const hex = (hash >>> 0).toString(16).padStart(8, '0')
  return `${kind}:${hex}:${trimmed.length}`
}

/** 解析 `pptx-deck` 代码块内容为标准幻灯片数据（JSON 解析失败时自动回退 Markdown 切页） */
export const parseDeckFromCodeBlock = (code: string): SlideDeck => {
  const cleaned = code.trim()
  const first = cleaned.indexOf('{')
  const last = cleaned.lastIndexOf('}')
  if (first !== -1 && last > first) {
    try {
      const parsed = JSON.parse(cleaned.slice(first, last + 1)) as unknown
      if (typeof parsed === 'object' && parsed !== null) {
        return normalizeSlideDeck(parsed, 'AI 演示文稿')
      }
    } catch {
      // 解析失败时自动退回到 Markdown 智能切页
    }
  }
  return markdownToSlideDeck(cleaned || '# AI 演示文稿')
}

const isParentNode = (node: Node): node is Node & { children: Node[] } =>
  'children' in node && Array.isArray((node as { children?: unknown }).children)

const isCodeNode = (node: Node): node is Code => node.type === 'code'

const collectOfficeCodeBlocks = (
  node: Node,
  out: Array<{ kind: 'ppt' | 'word' | 'excel'; value: string }>
) => {
  if (isCodeNode(node)) {
    const lang = (node.lang ?? '').toLowerCase()
    if (lang === 'pptx-deck' || lang === 'word-doc' || lang === 'excel-book') {
      if (node.value.trim()) {
        out.push({
          kind: lang === 'pptx-deck' ? 'ppt' : lang === 'excel-book' ? 'excel' : 'word',
          value: node.value,
        })
      }
    }
    return
  }
  if (isParentNode(node)) {
    for (const child of node.children) {
      collectOfficeCodeBlocks(child, out)
    }
  }
}

/** 从已完成的助手消息中提取内嵌 PPT / Word / Excel 文档记录，结果按消息对象 WeakMap 缓存 */
export const extractArtifactsFromAssistantMessage = (
  message: AssistantMessage
): SessionOfficeArtifact[] => {
  if (message.status === 'streaming' || message.status === 'pending') {
    return []
  }
  const cached = messageArtifactCache.get(message)
  if (cached) {
    return cached
  }

  const text = message.blocks
    .filter((block) => block.type === 'text' && !block.isTemplate)
    .map((block) => ('text' in block ? block.text : ''))
    .join('')

  if (!OFFICE_BLOCK_HINT_RE.test(text)) {
    const empty: SessionOfficeArtifact[] = []
    messageArtifactCache.set(message, empty)
    return empty
  }

  const ast = fromMarkdown(text)
  const blocks: Array<{ kind: 'ppt' | 'word' | 'excel'; value: string }> = []
  collectOfficeCodeBlocks(ast, blocks)

  const artifacts: SessionOfficeArtifact[] = blocks.map((block, blockIndex) => {
    const timestamp = message.createdAt + blockIndex
    const sourceHash = hashOfficeSource(block.kind, block.value)
    if (block.kind === 'ppt') {
      const deck = parseDeckFromCodeBlock(block.value)
      return {
        id: `msg:${message.id}:${blockIndex}`,
        kind: 'ppt',
        title: deck.title || 'AI 演示文稿',
        createdAt: timestamp,
        updatedAt: timestamp,
        sourceHash,
        sourceMessageId: message.id,
        sourceBlockIndex: blockIndex,
        referenceSourceText: block.value,
        deck,
      }
    }
    if (block.kind === 'excel') {
      const workbook = parseWorkbookFromCodeBlock(block.value)
      return {
        id: `msg:${message.id}:${blockIndex}`,
        kind: 'excel',
        title: workbook.title || '智能电子表格',
        createdAt: timestamp,
        updatedAt: timestamp,
        sourceHash,
        sourceMessageId: message.id,
        sourceBlockIndex: blockIndex,
        referenceSourceText: block.value,
        workbook,
      }
    }
    const markdown = block.value
    const title = extractDocTitleFromMarkdown(markdown, 'Word 文档')
    return {
      id: `msg:${message.id}:${blockIndex}`,
      kind: 'word',
      title,
      subtitle: '',
      author: 'my-whale',
      theme: 'business',
      docType: 'report',
      includeHeaderFooter: true,
      markdown,
      createdAt: timestamp,
      updatedAt: timestamp,
      sourceHash,
      sourceMessageId: message.id,
      sourceBlockIndex: blockIndex,
      referenceSourceText: block.value,
    }
  })

  messageArtifactCache.set(message, artifacts)
  return artifacts
}

/** 汇总单个会话专属的文档目录（合并已持久化的修改版本与可见历史消息里的文档代码块，按更新时间倒序） */
export const extractSessionOfficeArtifacts = (session: Session): SessionOfficeArtifact[] => {
  const deletedIds = new Set(session.officeArtifactDeletedIds ?? [])
  const byId = new Map<string, SessionOfficeArtifact>()
  const seenHashes = new Set<string>()

  for (const saved of session.officeArtifacts ?? []) {
    if (deletedIds.has(saved.id)) {
      continue
    }
    byId.set(saved.id, saved)
    if (saved.sourceHash) {
      seenHashes.add(saved.sourceHash)
    }
  }

  for (const message of getVisibleMessages(session)) {
    if (message.role !== 'assistant') {
      continue
    }
    const extracted = extractArtifactsFromAssistantMessage(message)
    for (const item of extracted) {
      if (deletedIds.has(item.id) || byId.has(item.id)) {
        continue
      }
      if (item.sourceHash && seenHashes.has(item.sourceHash)) {
        continue
      }
      byId.set(item.id, item)
      if (item.sourceHash) {
        seenHashes.add(item.sourceHash)
      }
    }
  }

  return [...byId.values()].sort((a, b) => b.updatedAt - a.updatedAt)
}
