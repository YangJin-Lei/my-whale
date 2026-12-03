import pptxSkillRaw from './pptx-design.skill.md?raw'
import xlsxSkillRaw from './xlsx-design.skill.md?raw'

const FRONTMATTER_RE = /^---[\r\n][\s\S]*?[\r\n]---[\r\n]*/

const stripFrontmatter = (raw: string): string => raw.replace(FRONTMATTER_RE, '').trim()

export const PPTX_DESIGN_SKILL = stripFrontmatter(pptxSkillRaw)

export const XLSX_DESIGN_SKILL = stripFrontmatter(xlsxSkillRaw)
