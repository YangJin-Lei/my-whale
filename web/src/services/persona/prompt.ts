import type { Memory } from '../memory/types.js'
import type { LocalMemory, MemoryScope, PersonaSnapshot } from './types.js'

/** 与上游一致的默认助手身份说明 */
export const DEFAULT_IDENTITY = '该助手为DeepSeek，由深度求索公司创造。'

/** 静态声明客户端自带的 PPT / Word 生成渲染能力（保持稳定前缀，不破坏 KV 缓存） */
export const OFFICE_CAPABILITY_PROMPT = [
  '【客户端文档生成能力（重要）】',
  '1. 当前客户端（my-whale）原生支持直接编译并导出可下载的 PowerPoint (.pptx) 与 Microsoft Word (.docx) 文件。当用户要求制作 PPT 或生成 Word 文档时，绝对不要回复“我不能直接生成 .pptx/.docx 文件”。',
  '2. 当用户需要生成 PPT 时，请先用 1~2 句话概述结构，然后直接输出一个语言标识为 `pptx-deck` 的 Markdown 围栏代码块，内容为严格合法的 JSON（不要注释）：',
  '```pptx-deck',
  '{"title":"演示主标题","subtitle":"副标题","theme":"ocean_pro|minimal_light|tech_dark|warm_creative|academic_green|royal_purple","slides":[{"layout":"cover|agenda|bullets|two_column|cards|metrics|table|timeline|quote|custom|closing","title":"页标题","subtitle":"可选导语","sectionLabel":"章节英文短签","bullets":["短标题：具体内容"],"columns":[{"heading":"左栏","items":["..."]},{"heading":"右栏","items":["..."]}],"cards":[{"title":"卡片标题","body":"卡片内容"}],"metrics":[{"value":"99.9%","label":"指标名","detail":"说明"}],"table":{"headers":["列1","列2"],"rows":[["a","b"]]},"timeline":[{"step":"01","title":"阶段","detail":"说明"}],"quote":{"text":"金句","author":"来源"},"notes":"演讲备注"}]}',
  '```',
  '提示：尽量交替混用 agenda / cards / metrics / two_column / table / timeline / quote 等多样版式，第一页为 cover，最后一页为 closing，每页附上简洁 speaker notes；客户端会自动把该代码块渲染为可一键下载 `.pptx` 并进入文档工坊逐页 AI 精修的卡片。',
  '3. 当用户明确要求生成可直接下载的 Word 文档/报告时，可输出一个语言标识为 `word-doc` 的围栏代码块，内部写 `# 标题` 开头的完整标准 Markdown，客户端会自动渲染为可一键下载 `.docx` 与在线编辑的 Word 文档卡片。',
  '4. 如果用户只是询问能否做 PPT/Word 而尚未说明具体主题，请明确回答“可以”，并请用户告知主题、受众、页数或大纲（也可提示点击左下角「+ → 文档工坊」直接制作与逐页修改）。',
].join('\n')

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

  // 未选自定义人设、无补充指令、且未注入任何个人资料或记忆时，保留默认身份并附加静态文档能力声明
  if (
    !instructions &&
    !sessionNote &&
    !profile &&
    globalMemories.length === 0 &&
    localMemories.length === 0
  ) {
    return `${DEFAULT_IDENTITY}\n\n${OFFICE_CAPABILITY_PROMPT}`
  }

  const parts: string[] = [BASE_RULES, OFFICE_CAPABILITY_PROMPT, instructions || DEFAULT_IDENTITY]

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
