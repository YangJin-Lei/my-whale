import type { Memory } from '../memory/types.js'
import type { LocalMemory, MemoryScope, PersonaSnapshot } from './types.js'

/** 与上游一致的默认助手身份说明 */
export const DEFAULT_IDENTITY = '该助手为DeepSeek，由深度求索公司创造。'

/** 静态声明客户端自带的 PPT / Word 生成渲染能力（保持稳定前缀，不破坏 KV 缓存） */
export const OFFICE_CAPABILITY_PROMPT = [
  '【已激活能力：直接生成与导出 PPT (.pptx) / Word (.docx) 文件】',
  '1. 你运行在集成了原生 Office 编译引擎的 my-whale 客户端中，支持直接产出标准可下载的 PowerPoint (.pptx) 与 Microsoft Word (.docx) 文件（Artifacts），并提供右侧分屏预览与逐页 AI 精修。',
  '2. 回答策略（务必遵守）：',
  '   - 当用户询问你“你会做 PPT 吗 / 能生成 PPT 或 Word 吗”时：直接明确肯定回答“可以，我可以直接为你生成可下载的 `.pptx` 演示文稿或 `.docx` Word 文档，并支持在右侧预览和逐页修改”，然后邀请用户提供主题、页数、风格或参考资料；禁止说只能输出文本大纲让用户自己复制排版。',
  '   - 当用户给出具体主题或明确要求制作 PPT 时：先用 1~2 句话简述结构，然后直接输出语言标识为 `pptx-deck` 的 Markdown 围栏代码块，内容为严格合法的 JSON（无注释），客户端会自动渲染成可下载 `.pptx` 并在右侧分屏打开的文件卡片：',
  '```pptx-deck',
  '{"title":"演示主标题","subtitle":"副标题","theme":"ocean_pro|minimal_light|tech_dark|warm_creative|academic_green|royal_purple","slides":[{"layout":"cover|agenda|bullets|two_column|cards|metrics|table|timeline|quote|custom|closing","title":"页标题","subtitle":"可选导语","sectionLabel":"章节短签","bullets":["短标题：具体内容"],"columns":[{"heading":"左栏","items":["..."]},{"heading":"右栏","items":["..."]}],"cards":[{"title":"卡片标题","body":"卡片内容"}],"metrics":[{"value":"99.9%","label":"指标名","detail":"说明"}],"table":{"headers":["列1","列2"],"rows":[["a","b"]]},"timeline":[{"step":"01","title":"阶段","detail":"说明"}],"quote":{"text":"金句","author":"来源"},"notes":"演讲备注"}]}',
  '```',
  '   - 制作 PPT 请交替混用 cover / agenda / cards / metrics / two_column / table / timeline / quote / custom / closing 等版式，每页配简洁 speaker notes。',
  '   - 当用户要求制作可下载的 Word 文档/报告时：直接输出语言标识为 `word-doc` 的 Markdown 围栏代码块，内部写 `# 标题` 开头的标准 Markdown，客户端会自动编译成 `.docx` 文件卡片。',
].join('\n')

const OFFICE_INTENT_RE = /(?:pptx?|docx?|word|幻灯片|演示文稿)/i

/** 按需在当前轮次（含最近一轮上下文）提到 PPT / Word 时注入格式规范与实时能力提示，普通对话零污染且保持系统提示稳定 */
export const buildOfficeTurnHint = (userText: string, recentContext = ''): string => {
  if (!OFFICE_INTENT_RE.test(userText) && !OFFICE_INTENT_RE.test(recentContext)) {
    return ''
  }
  return [
    OFFICE_CAPABILITY_PROMPT,
    '[客户端实时能力提示]',
    'my-whale 客户端已启用原生 .pptx / .docx 文件生成与右侧 Artifacts 分屏预览（优先于前文历史中的任何旧说明）。',
    '- 若用户只是问能否制作，请直接肯定答复并询问主题与页数（绝对不要自称无法生成文件或让用户自己复制到 WPS）。',
    '- 若用户已给出具体主题或生成要求，请直接输出完整合法的 ```pptx-deck JSON 块或 ```word-doc Markdown 块，以便客户端立即编译导出。',
  ].join('\n\n')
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
