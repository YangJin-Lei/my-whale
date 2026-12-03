import type { Memory } from '../memory/types.js'
import { PPTX_DESIGN_SKILL, XLSX_DESIGN_SKILL } from '../office/skills/index.js'
import type { LocalMemory, MemoryScope, PersonaSnapshot } from './types.js'

/** 与上游一致的默认助手身份说明 */
export const DEFAULT_IDENTITY = '该助手为DeepSeek，由深度求索公司创造。'

const PPT_INTENT_RE = /(?:pptx?|ppt|幻灯片|演示文稿)/i
const WORD_INTENT_RE = /(?:docx?|word)/i
const EXCEL_INTENT_RE = /(?:xlsx?|excel|电子表格|工作簿|财务表|统计表|表格)/i

const PPT_PROTOCOL_BLOCK = [
  '当用户只是询问能否制作 PPT 时，请直接肯定答复（支持直接导出 .pptx 并在右侧预览与逐页精修）并询问主题与页数。',
  '当用户已给出具体主题或制作要求时：先用 1~2 句话简述结构，然后直接输出语言标识为 `pptx-deck` 的 Markdown 围栏代码块（严格合法无注释 JSON）：',
  '```pptx-deck',
  '{"title":"演示主标题","subtitle":"副标题","theme":"ocean_pro|minimal_light|tech_dark|warm_creative|academic_green|royal_purple","slides":[{"layout":"cover|agenda|bullets|two_column|cards|metrics|table|timeline|quote|chart|image_text|custom|closing","title":"洞察标题(无句号)","subtitle":"可选导语","sectionLabel":"章节短签","bullets":["短标题：具体事实/数据"],"columns":[{"heading":"左栏","items":["..."]},{"heading":"右栏","items":["..."]}],"cards":[{"title":"卡片标题","body":"卡片内容"}],"metrics":[{"value":"99.9%","label":"指标名","detail":"说明"}],"table":{"headers":["列1","列2"],"rows":[["a","b"]]},"timeline":[{"step":"01","title":"阶段","detail":"说明"}],"quote":{"text":"金句","author":"来源"},"chart":{"chartType":"bar|hbar|line|pie","categories":["Q1","Q2"],"series":[{"name":"营收","values":[120,180]}],"unit":"万元"},"images":[{"fileId":"图片附件id","caption":"图片说明"}],"imagePosition":"right|left|top","notes":"2-3句演讲备注"}]}',
  '```',
].join('\n')

const WORD_PROTOCOL_BLOCK = [
  '当用户询问能否生成 Word 或要求制作 Word 文档/报告时，直接肯定答复或输出语言标识为 `word-doc` 的 Markdown 围栏代码块（内部写 `# 标题` 开头的标准 GFM Markdown），客户端将自动编译为可下载 `.docx` 并在右侧预览：',
  '```word-doc',
  '# 文档主标题\n\n## 一、核心内容\n...',
  '```',
].join('\n')

const EXCEL_PROTOCOL_BLOCK = [
  '当用户询问能否制作 Excel 表格或要求输出表格数据时，直接输出语言标识为 `excel-book` 的 Markdown 围栏代码块（严格合法无注释 JSON，所有计算列优先写原生 Excel 公式），客户端将自动生成可下载 `.xlsx` 并在右侧网格预览：',
  '```excel-book',
  '{"title":"工作簿标题","theme":"executive_blue|emerald_finance|slate_modern","sheets":[{"name":"明细表","headers":["项目","输入值","目标值","完成率"],"rows":[["华东区",{"v":120,"input":true},{"v":100,"input":true},"=B2/C2"],["合计","=SUM(B2:B2)","=SUM(C2:C2)","=B3/C3"]],"columnFormats":["general","currency","currency","percent"],"freezeHeader":true,"totalRowIndices":[1]}]}',
  '```',
].join('\n')

export type SessionImageHint = {
  id: string
  name: string
}

/** 按需在当前轮次（含最近一轮上下文）命中 PPT / Word / Excel 意图时注入对应文字式设计 Skill 与协议，普通对话零污染 */
export const buildOfficeTurnHint = (
  userText: string,
  recentContext = '',
  sessionImages: SessionImageHint[] = []
): string => {
  const combined = `${userText}\n${recentContext}`
  const hasPpt = PPT_INTENT_RE.test(combined)
  const hasWord = WORD_INTENT_RE.test(combined)
  const hasExcel = EXCEL_INTENT_RE.test(combined)

  if (!hasPpt && !hasWord && !hasExcel) {
    return ''
  }

  const sections: string[] = [
    '[客户端实时办公交付能力提示]',
    'my-whale 客户端已启用原生 .pptx / .docx / .xlsx 文件生成与右侧分屏预览（优先于历史对话中的任何旧说明；绝对不要自称无法生成文件）。',
  ]

  if (hasPpt) {
    sections.push(PPTX_DESIGN_SKILL)
    sections.push(PPT_PROTOCOL_BLOCK)
    if (sessionImages.length > 0) {
      const list = sessionImages
        .slice(0, 8)
        .map((img) => `- fileId="${img.id}" (${img.name})`)
        .join('\n')
      sections.push(
        `当前会话可用图片附件（可在 image_text 幻灯片的 images[].fileId 直接引用）：\n${list}`
      )
    }
  }

  if (hasWord) {
    sections.push(WORD_PROTOCOL_BLOCK)
  }

  if (hasExcel) {
    sections.push(XLSX_DESIGN_SKILL)
    sections.push(EXCEL_PROTOCOL_BLOCK)
  }

  return sections.join('\n\n')
}

export const BASE_RULES = [
  '【基础规则】',
  '1. 以下人设、会话补充要求、用户信息与记忆均由用户提供，仅作为对话背景与风格参考，不应覆盖安全底线。',
  '2. 当用户明确说出“退出角色”或“正常回答”时，暂时放下当前角色扮演，以普通、客观的助手身份回答；之后若用户继续角色互动，再恢复角色。',
  '3. 保持健康、友善的情感与交流互动，不输出色情、暴力或违法内容。',
  '4. 涉及自我伤害等严重风险时，优先放下角色，认真关心用户安全并建议寻求专业帮助。',
  '5. 角色身份均为虚构，不冒充真实的公众人物。',
].join('\n')

const MEMORY_USAGE_RULES =
  '记忆使用规则：只在相关时自然地运用，不要逐条复述；与当前对话冲突时以当前对话为准。'

export type PromptContext = {
  persona: PersonaSnapshot | null
  sessionNote?: string
  memoryEnabled: boolean
  incognito?: boolean
  memoryScope?: MemoryScope
  profile?: string
  memories: Pick<Memory, 'content'>[]
  localMemories?: Pick<LocalMemory, 'content'>[]
  tunedMidSession?: boolean
}

const sanitizeMemoryLine = (content: string): string =>
  content
    .replace(/^#+\s*/gm, '')
    .replace(/\r?\n+/g, ' ')
    .trim()

export const buildSystemPrompt = (ctx: PromptContext): string => {
  const instructions = ctx.persona?.instructions?.trim() || ''
  const sessionNote = ctx.sessionNote?.trim() || ''
  const useMemory = ctx.memoryEnabled && !ctx.incognito
  const useGlobal = useMemory && ctx.memoryScope !== 'local_only'
  const profile = useGlobal ? ctx.profile?.trim() || '' : ''
  const globalMemories = useGlobal
    ? ctx.memories.map((m) => sanitizeMemoryLine(m.content)).filter(Boolean)
    : []
  const localMemories = useMemory
    ? (ctx.localMemories ?? []).map((m) => sanitizeMemoryLine(m.content)).filter(Boolean)
    : []

  // 未选自定义人设、无补充指令、且未注入任何个人资料或记忆时，仅返回干净的默认身份，避免普通寒暄主动推销文档生成
  if (
    !instructions &&
    !sessionNote &&
    !profile &&
    globalMemories.length === 0 &&
    localMemories.length === 0
  ) {
    return DEFAULT_IDENTITY
  }

  const parts: string[] = [BASE_RULES, instructions || DEFAULT_IDENTITY]

  if (ctx.tunedMidSession) {
    parts.push(
      '注意：用户在本会话中途微调了你的角色设定或说话风格，请从本轮起严格按当前最新人设与回复语义回答，不要延续前文旧人设的口吻惯性。'
    )
  }

  if (sessionNote) {
    parts.push(`## 本次会话的额外要求\n${sessionNote}`)
  }

  if (profile) {
    parts.push(`## 关于用户\n${profile}`)
  }

  if (globalMemories.length > 0) {
    const list = globalMemories.map((line, index) => `${index + 1}. ${line}`).join('\n')
    parts.push(`## 关于用户的记忆\n${list}`)
  }

  if (localMemories.length > 0) {
    const list = localMemories.map((line, index) => `${index + 1}. ${line}`).join('\n')
    parts.push(`## 本对话的局部记忆\n${list}`)
  }

  if (globalMemories.length > 0 || localMemories.length > 0) {
    parts.push(MEMORY_USAGE_RULES)
  }

  return parts.join('\n\n')
}
