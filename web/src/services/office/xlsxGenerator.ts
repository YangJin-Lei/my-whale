import {
  EXCEL_THEMES,
  type ExcelCellInput,
  type ExcelCellObject,
  type ExcelNumberFormat,
  type ExcelSheetData,
  type ExcelThemeConfig,
  type ExcelThemeId,
  type ExcelWorkbookData,
} from './types.js'
import { escapeXml, isoNow, packZipEntries } from './xml.js'

export const EXCEL_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

export type EvaluatedCell = {
  raw: string
  formula: string | null
  display: string
  numericValue: number | null
  scalarValue: string | number | boolean
  isFormula: boolean
  isInput: boolean
  isTotalRow: boolean
  fmt: ExcelNumberFormat
  bold: boolean
  align: 'left' | 'center' | 'right'
}

export const colIndexToLetter = (index: number): string => {
  let n = index
  let out = ''
  while (n >= 0) {
    out = String.fromCharCode((n % 26) + 65) + out
    n = Math.floor(n / 26) - 1
  }
  return out
}

export const colLettersToIndex = (letters: string): number => {
  let acc = 0
  for (let i = 0; i < letters.length; i += 1) {
    acc = acc * 26 + (letters.charCodeAt(i) - 64)
  }
  return acc - 1
}

type UnpackedCell = {
  v: string | number | boolean | null
  f?: string
  fmt?: ExcelNumberFormat
  bold?: boolean
  input?: boolean
  align?: 'left' | 'center' | 'right'
}

export const unpackExcelCell = (cell: ExcelCellInput | undefined): UnpackedCell => {
  if (cell === undefined || cell === null) {
    return { v: '' }
  }
  if (typeof cell === 'string') {
    const trimmed = cell.trim()
    if (trimmed.startsWith('=')) {
      return { v: null, f: trimmed }
    }
    return { v: cell }
  }
  if (typeof cell === 'number' || typeof cell === 'boolean') {
    return { v: cell }
  }
  const fRaw = typeof cell.f === 'string' && cell.f.trim() ? cell.f.trim() : undefined
  const fNorm = fRaw ? (fRaw.startsWith('=') ? fRaw : `=${fRaw}`) : undefined
  if (!fNorm && typeof cell.v === 'string' && cell.v.trim().startsWith('=')) {
    return { ...cell, v: null, f: cell.v.trim() }
  }
  return { ...cell, f: fNorm }
}

const VALID_NUM_FMTS = new Set<ExcelNumberFormat>([
  'general',
  'number',
  'integer',
  'currency',
  'percent',
])

const sanitizeSheetName = (raw: string, fallback: string): string => {
  const cleaned = raw
    .replace(/[\\/*?:[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 31)
  return cleaned || fallback
}

const normalizeCellInput = (raw: unknown): ExcelCellInput => {
  if (raw === null || raw === undefined) {
    return ''
  }
  if (typeof raw === 'string' || typeof raw === 'number' || typeof raw === 'boolean') {
    return raw
  }
  if (typeof raw === 'object') {
    const o = raw as Record<string, unknown>
    const f = typeof o.f === 'string' && o.f.trim() ? o.f.trim() : undefined
    const vRaw = o.v
    const v: string | number | boolean | null =
      typeof vRaw === 'string' || typeof vRaw === 'number' || typeof vRaw === 'boolean'
        ? vRaw
        : null
    const fmtRaw = typeof o.fmt === 'string' ? (o.fmt as ExcelNumberFormat) : undefined
    const fmt = fmtRaw && VALID_NUM_FMTS.has(fmtRaw) ? fmtRaw : undefined
    const align =
      o.align === 'left' || o.align === 'center' || o.align === 'right' ? o.align : undefined
    const out: ExcelCellObject = {
      v,
      ...(f ? { f: f.startsWith('=') ? f : `=${f}` } : {}),
      ...(fmt ? { fmt } : {}),
      ...(o.bold === true ? { bold: true } : {}),
      ...(o.input === true ? { input: true } : {}),
      ...(align ? { align } : {}),
    }
    return out
  }
  return String(raw)
}

/** 清洗并规范化 LLM 输出的 excel-book JSON */
export const normalizeWorkbookData = (
  raw: unknown,
  fallbackTitle = '智能电子表格',
  defaultTheme: ExcelThemeId = 'executive_blue'
): ExcelWorkbookData => {
  const obj = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {}
  const title = (typeof obj.title === 'string' && obj.title.trim()) || fallbackTitle
  const rawTheme = typeof obj.theme === 'string' ? (obj.theme as ExcelThemeId) : defaultTheme
  const theme: ExcelThemeId = rawTheme in EXCEL_THEMES ? rawTheme : defaultTheme

  const rawSheets = Array.isArray(obj.sheets) ? obj.sheets : []
  const usedNames = new Set<string>()
  const sheets: ExcelSheetData[] = rawSheets
    .map((entry, idx): ExcelSheetData | null => {
      if (typeof entry !== 'object' || entry === null) {
        return null
      }
      const so = entry as Record<string, unknown>
      const baseName = sanitizeSheetName(
        typeof so.name === 'string' ? so.name : '',
        `Sheet${idx + 1}`
      )
      let name = baseName
      let suffix = 2
      while (usedNames.has(name.toLowerCase())) {
        const tail = `_${suffix}`
        name = `${baseName.slice(0, 31 - tail.length)}${tail}`
        suffix += 1
      }
      usedNames.add(name.toLowerCase())

      const headers = Array.isArray(so.headers)
        ? so.headers.map((h) => (h === null || h === undefined ? '' : String(h).trim()))
        : []
      const rows = Array.isArray(so.rows)
        ? so.rows.map((r) => (Array.isArray(r) ? r.map(normalizeCellInput) : []))
        : []
      const colCount = Math.max(headers.length, ...rows.map((r) => r.length), 1)
      const paddedHeaders = Array.from({ length: colCount }, (_, i) => headers[i] ?? `列 ${i + 1}`)
      const paddedRows = rows.map((r) => Array.from({ length: colCount }, (_, i) => r[i] ?? ''))
      const columnFormats = Array.isArray(so.columnFormats)
        ? so.columnFormats.map(
            (f): ExcelNumberFormat =>
              typeof f === 'string' && VALID_NUM_FMTS.has(f as ExcelNumberFormat)
                ? (f as ExcelNumberFormat)
                : 'general'
          )
        : undefined
      const totalRowIndices = Array.isArray(so.totalRowIndices)
        ? so.totalRowIndices
            .map((n) => Number(n))
            .filter((n) => Number.isInteger(n) && n >= 0 && n < paddedRows.length)
        : undefined
      return {
        id: typeof so.id === 'string' && so.id.trim() ? so.id.trim() : `sheet-${idx + 1}`,
        name,
        headers: paddedHeaders,
        rows: paddedRows,
        ...(columnFormats ? { columnFormats } : {}),
        freezeHeader: so.freezeHeader !== false,
        ...(totalRowIndices && totalRowIndices.length > 0 ? { totalRowIndices } : {}),
      }
    })
    .filter((item): item is ExcelSheetData => item !== null)

  if (sheets.length === 0) {
    return {
      title,
      author: 'my-whale',
      theme,
      sheets: [
        {
          id: 'sheet-1',
          name: 'Sheet1',
          headers: ['项目', '数值'],
          rows: [['示例项', 0]],
          columnFormats: ['general', 'number'],
          freezeHeader: true,
        },
      ],
    }
  }

  return {
    title,
    author: typeof obj.author === 'string' && obj.author.trim() ? obj.author.trim() : 'my-whale',
    theme,
    sheets,
  }
}

/** 从代码块或 Markdown 表格解析 ExcelWorkbookData */
export const parseWorkbookFromCodeBlock = (
  code: string,
  fallbackTitle = '智能电子表格'
): ExcelWorkbookData => {
  const cleaned = code.trim()
  const first = cleaned.indexOf('{')
  const last = cleaned.lastIndexOf('}')
  if (first !== -1 && last > first) {
    try {
      const parsed = JSON.parse(cleaned.slice(first, last + 1)) as unknown
      if (typeof parsed === 'object' && parsed !== null) {
        return normalizeWorkbookData(parsed, fallbackTitle)
      }
    } catch {
      // 回退 Markdown 表格解析
    }
  }

  const lines = cleaned
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith('|'))
  if (lines.length >= 2) {
    const splitRow = (line: string) =>
      line
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map((c) => c.trim())
    const headers = splitRow(lines[0])
    const dataLines = lines.slice(1).filter((l) => !/^\|?[\s:|-]+\|?$/.test(l))
    const rows: ExcelCellInput[][] = dataLines.map((line) =>
      splitRow(line).map((cell) => {
        if (cell.startsWith('=')) {
          return cell
        }
        const n = Number(cell.replace(/,/g, ''))
        return cell !== '' && Number.isFinite(n) ? n : cell
      })
    )
    return normalizeWorkbookData({
      title: fallbackTitle,
      sheets: [{ name: '数据表', headers, rows, freezeHeader: true }],
    })
  }

  return normalizeWorkbookData({ title: fallbackTitle })
}

type EvalScalar = number | string | boolean

const toNum = (v: EvalScalar): number => {
  if (typeof v === 'number') {
    return Number.isFinite(v) ? v : 0
  }
  if (typeof v === 'boolean') {
    return v ? 1 : 0
  }
  const n = Number(v.replace(/[¥$,%]/g, '').trim())
  return Number.isFinite(n) ? n : 0
}

type Token =
  | { kind: 'num'; val: number }
  | { kind: 'str'; val: string }
  | { kind: 'id'; val: string }
  | { kind: 'op'; val: string }
  | { kind: 'paren'; val: '(' | ')' }
  | { kind: 'comma' | 'colon' }

const tokenizeFormula = (expr: string): Token[] => {
  const tokens: Token[] = []
  let i = 0
  while (i < expr.length) {
    const ch = expr[i]
    if (/\s/.test(ch)) {
      i += 1
      continue
    }
    if (ch === '"' || ch === "'") {
      const quote = ch
      let end = i + 1
      let str = ''
      while (end < expr.length && expr[end] !== quote) {
        str += expr[end]
        end += 1
      }
      tokens.push({ kind: 'str', val: str })
      i = end + 1
      continue
    }
    if ((ch >= '0' && ch <= '9') || (ch === '.' && expr[i + 1] >= '0' && expr[i + 1] <= '9')) {
      let end = i + 1
      while (end < expr.length && /[0-9.]/.test(expr[end])) {
        end += 1
      }
      tokens.push({ kind: 'num', val: Number(expr.slice(i, end)) })
      i = end
      continue
    }
    if (ch === '(' || ch === ')') {
      tokens.push({ kind: 'paren', val: ch })
      i += 1
      continue
    }
    if (ch === ',') {
      tokens.push({ kind: 'comma' })
      i += 1
      continue
    }
    if (ch === ':') {
      tokens.push({ kind: 'colon' })
      i += 1
      continue
    }
    const two = expr.slice(i, i + 2)
    if (two === '>=' || two === '<=' || two === '<>') {
      tokens.push({ kind: 'op', val: two })
      i += 2
      continue
    }
    if ('+-*/=<>'.includes(ch)) {
      tokens.push({ kind: 'op', val: ch })
      i += 1
      continue
    }
    if (/[A-Za-z_$\u4e00-\u9fa5]/.test(ch)) {
      let end = i + 1
      while (end < expr.length && /[A-Za-z0-9_$!\u4e00-\u9fa5]/.test(expr[end])) {
        end += 1
      }
      tokens.push({ kind: 'id', val: expr.slice(i, end) })
      i = end
      continue
    }
    i += 1
  }
  return tokens
}

const parseCellRef = (
  raw: string,
  defaultSheet: ExcelSheetData,
  allSheets: ExcelSheetData[]
): { sheet: ExcelSheetData; col: number; row1: number } | null => {
  let targetSheet = defaultSheet
  let coord = raw
  const bangIdx = raw.indexOf('!')
  if (bangIdx > 0) {
    const sheetName = raw.slice(0, bangIdx).replace(/^'|'$/g, '').trim()
    const found = allSheets.find((s) => s.name === sheetName)
    if (!found) {
      return null
    }
    targetSheet = found
    coord = raw.slice(bangIdx + 1)
  }
  const clean = coord.replace(/\$/g, '')
  const m = clean.match(/^([A-Za-z]+)(\d+)$/)
  if (!m) {
    return null
  }
  const col = colLettersToIndex(m[1].toUpperCase())
  const row1 = Number.parseInt(m[2], 10)
  if (col < 0 || row1 < 1) {
    return null
  }
  return { sheet: targetSheet, col, row1 }
}

const formatDisplayValue = (val: EvalScalar, fmt: ExcelNumberFormat): string => {
  if (typeof val === 'boolean') {
    return val ? 'TRUE' : 'FALSE'
  }
  if (typeof val === 'string') {
    return val
  }
  if (!Number.isFinite(val)) {
    return '#NUM!'
  }
  switch (fmt) {
    case 'currency': {
      const abs = Math.abs(val).toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
      return val < 0 ? `-¥${abs}` : `¥${abs}`
    }
    case 'percent': {
      const pct = (val * 100).toFixed(1).replace(/\.0$/, '')
      return `${pct}%`
    }
    case 'integer':
      return Math.round(val).toLocaleString('en-US')
    case 'number':
      return Number.isInteger(val)
        ? val.toLocaleString('en-US')
        : val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    case 'general':
    default:
      return Number.isInteger(val) ? String(val) : String(Math.round(val * 10000) / 10000)
  }
}

/** 计算单个 Sheet 的全部单元格（支持原生公式与跨表引用） */
export const evaluateSheetFormulas = (
  sheet: ExcelSheetData,
  allSheets: ExcelSheetData[] = [sheet]
): EvaluatedCell[][] => {
  const totalSet = new Set(sheet.totalRowIndices ?? [])
  const cache = new Map<string, EvalScalar>()
  const visiting = new Set<string>()

  const getRawCellScalar = (targetSheet: ExcelSheetData, row1: number, col: number): EvalScalar => {
    if (row1 === 1) {
      return targetSheet.headers[col] ?? ''
    }
    const rIdx = row1 - 2
    if (rIdx < 0 || rIdx >= targetSheet.rows.length) {
      return ''
    }
    const key = `${targetSheet.name}!${row1}:${col}`
    const cached = cache.get(key)
    if (cached !== undefined) {
      return cached
    }
    if (visiting.has(key)) {
      return '#REF!'
    }
    const unpacked = unpackExcelCell(targetSheet.rows[rIdx]?.[col])
    if (unpacked.f) {
      visiting.add(key)
      const val = evalFormulaString(unpacked.f, targetSheet)
      visiting.delete(key)
      cache.set(key, val)
      return val
    }
    const v = unpacked.v ?? ''
    cache.set(key, v)
    return v
  }

  const evalRangeValues = (
    startRef: string,
    endRef: string,
    ctxSheet: ExcelSheetData
  ): EvalScalar[] => {
    const start = parseCellRef(startRef, ctxSheet, allSheets)
    const end = parseCellRef(endRef, start?.sheet ?? ctxSheet, allSheets)
    if (!start || !end || start.sheet !== end.sheet) {
      return []
    }
    const minCol = Math.min(start.col, end.col)
    const maxCol = Math.max(start.col, end.col)
    const minRow = Math.min(start.row1, end.row1)
    const maxRow = Math.min(Math.max(start.row1, end.row1), start.sheet.rows.length + 1)
    const values: EvalScalar[] = []
    for (let r = minRow; r <= maxRow; r += 1) {
      for (let c = minCol; c <= maxCol; c += 1) {
        values.push(getRawCellScalar(start.sheet, r, c))
      }
    }
    return values
  }

  const evalFormulaString = (rawFormula: string, ctxSheet: ExcelSheetData): EvalScalar => {
    const expr = rawFormula.trim().replace(/^=/, '')
    if (!expr) {
      return ''
    }
    const tokens = tokenizeFormula(expr)
    let pos = 0

    const peek = (): Token | undefined => tokens[pos]
    const consume = (): Token | undefined => {
      const tok = tokens[pos]
      pos += 1
      return tok
    }

    const parseRangeOrExpr = (): EvalScalar[] => {
      const firstTok = peek()
      const secondTok = tokens[pos + 1]
      const thirdTok = tokens[pos + 2]
      if (firstTok?.kind === 'id' && secondTok?.kind === 'colon' && thirdTok?.kind === 'id') {
        consume()
        consume()
        consume()
        return evalRangeValues(firstTok.val, thirdTok.val, ctxSheet)
      }
      return [parseComparison()]
    }

    const parseComparison = (): EvalScalar => {
      let left = parseAddSub()
      for (;;) {
        const tok = peek()
        if (
          tok?.kind === 'op' &&
          (tok.val === '=' ||
            tok.val === '<>' ||
            tok.val === '>' ||
            tok.val === '>=' ||
            tok.val === '<' ||
            tok.val === '<=')
        ) {
          consume()
          const right = parseAddSub()
          if (tok.val === '=') {
            left = left === right
          } else if (tok.val === '<>') {
            left = left !== right
          } else if (tok.val === '>') {
            left = toNum(left) > toNum(right)
          } else if (tok.val === '>=') {
            left = toNum(left) >= toNum(right)
          } else if (tok.val === '<') {
            left = toNum(left) < toNum(right)
          } else {
            left = toNum(left) <= toNum(right)
          }
          continue
        }
        break
      }
      return left
    }

    const parseAddSub = (): EvalScalar => {
      let left = parseMulDiv()
      for (;;) {
        const tok = peek()
        if (tok?.kind === 'op' && (tok.val === '+' || tok.val === '-')) {
          consume()
          const right = parseMulDiv()
          left = tok.val === '+' ? toNum(left) + toNum(right) : toNum(left) - toNum(right)
          continue
        }
        break
      }
      return left
    }

    const parseMulDiv = (): EvalScalar => {
      let left = parseUnary()
      for (;;) {
        const tok = peek()
        if (tok?.kind === 'op' && (tok.val === '*' || tok.val === '/')) {
          consume()
          const right = parseUnary()
          if (tok.val === '*') {
            left = toNum(left) * toNum(right)
          } else {
            const denom = toNum(right)
            left = denom === 0 ? '#DIV/0!' : toNum(left) / denom
          }
          continue
        }
        break
      }
      return left
    }

    const parseUnary = (): EvalScalar => {
      const tok = peek()
      if (tok?.kind === 'op' && (tok.val === '+' || tok.val === '-')) {
        consume()
        const v = parseUnary()
        return tok.val === '-' ? -toNum(v) : toNum(v)
      }
      return parsePrimary()
    }

    const parsePrimary = (): EvalScalar => {
      const tok = consume()
      if (!tok) {
        return 0
      }
      if (tok.kind === 'num') {
        return tok.val
      }
      if (tok.kind === 'str') {
        return tok.val
      }
      const isPeekParen = (ch: '(' | ')') => {
        const nextTok = peek()
        return nextTok?.kind === 'paren' && nextTok.val === ch
      }
      if (tok.kind === 'paren' && tok.val === '(') {
        const val = parseComparison()
        if (isPeekParen(')')) {
          consume()
        }
        return val
      }
      if (tok.kind === 'id') {
        const upper = tok.val.toUpperCase()
        if (upper === 'TRUE') {
          return true
        }
        if (upper === 'FALSE') {
          return false
        }
        if (isPeekParen('(')) {
          consume()
          const argGroups: EvalScalar[][] = []
          if (!isPeekParen(')')) {
            for (;;) {
              argGroups.push(parseRangeOrExpr())
              if (peek()?.kind === 'comma') {
                consume()
                continue
              }
              break
            }
          }
          if (isPeekParen(')')) {
            consume()
          }
          const flat = argGroups.flat()
          const nums = flat.filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
          switch (upper) {
            case 'SUM':
              return nums.reduce((a, b) => a + b, 0)
            case 'AVERAGE':
            case 'AVG':
              return nums.length > 0 ? nums.reduce((a, b) => a + b, 0) / nums.length : 0
            case 'MIN':
              return nums.length > 0 ? Math.min(...nums) : 0
            case 'MAX':
              return nums.length > 0 ? Math.max(...nums) : 0
            case 'COUNT':
              return nums.length
            case 'COUNTA':
              return flat.filter((v) => v !== '' && v !== null).length
            case 'ABS':
              return Math.abs(toNum(flat[0] ?? 0))
            case 'ROUND': {
              const target = toNum(argGroups[0]?.[0] ?? 0)
              const digits = Math.max(0, Math.min(8, Math.round(toNum(argGroups[1]?.[0] ?? 0))))
              const factor = 10 ** digits
              return Math.round(target * factor) / factor
            }
            case 'IF': {
              const cond = argGroups[0]?.[0]
              const truthy = typeof cond === 'boolean' ? cond : toNum(cond ?? 0) !== 0
              return truthy ? (argGroups[1]?.[0] ?? '') : (argGroups[2]?.[0] ?? '')
            }
            default:
              return '#NAME?'
          }
        }
        const ref = parseCellRef(tok.val, ctxSheet, allSheets)
        if (ref) {
          return getRawCellScalar(ref.sheet, ref.row1, ref.col)
        }
        return tok.val
      }
      return 0
    }

    try {
      return parseComparison()
    } catch {
      return '#ERR!'
    }
  }

  return sheet.rows.map((row, rIdx) => {
    const isTotalRow = totalSet.has(rIdx)
    return sheet.headers.map((_, cIdx) => {
      const unpacked = unpackExcelCell(row[cIdx])
      const fmt: ExcelNumberFormat = unpacked.fmt ?? sheet.columnFormats?.[cIdx] ?? 'general'
      const isFormula = Boolean(unpacked.f)
      const scalar = unpacked.f ? getRawCellScalar(sheet, rIdx + 2, cIdx) : (unpacked.v ?? '')
      const numericValue = typeof scalar === 'number' && Number.isFinite(scalar) ? scalar : null
      const display = formatDisplayValue(scalar, fmt)
      const align =
        unpacked.align ?? (numericValue !== null || fmt !== 'general' ? 'right' : 'left')
      const raw = unpacked.f ?? (unpacked.v === null ? '' : String(unpacked.v))
      return {
        raw,
        formula: unpacked.f ?? null,
        display,
        numericValue,
        scalarValue: scalar,
        isFormula,
        isInput: Boolean(unpacked.input && !isFormula),
        isTotalRow,
        fmt,
        bold: Boolean(unpacked.bold || isTotalRow),
        align,
      }
    })
  })
}

const buildStylesXml = (theme: ExcelThemeConfig): string => {
  const numFormats: ExcelNumberFormat[] = ['general', 'number', 'integer', 'currency', 'percent']
  const numFmtIds: Record<ExcelNumberFormat, number> = {
    general: 0,
    number: 164,
    integer: 165,
    currency: 166,
    percent: 167,
  }
  const aligns: Array<'left' | 'center' | 'right'> = ['left', 'center', 'right']
  const rows: Array<{
    fontId: number
    fillId: number
    borderId: number
    numFmtId: number
    align: 'left' | 'center' | 'right'
  }> = []

  // xf 0: 默认常规
  rows.push({ fontId: 0, fillId: 0, borderId: 0, numFmtId: 0, align: 'left' })
  // xf 1: 表头样式 (白色粗体 + 主题表头底色)
  rows.push({ fontId: 1, fillId: 2, borderId: 1, numFmtId: 0, align: 'center' })

  // 变体矩阵 (index 从 2 开始): kind (normal | zebra | input | inputZebra | total) x fmt x align
  const kinds = [
    { fontId: 0, fillId: 0, borderId: 1 }, // normal
    { fontId: 0, fillId: 3, borderId: 1 }, // zebra
    { fontId: 2, fillId: 0, borderId: 1 }, // input
    { fontId: 2, fillId: 3, borderId: 1 }, // inputZebra
    { fontId: 3, fillId: 4, borderId: 2 }, // total
  ]
  for (const k of kinds) {
    for (const f of numFormats) {
      for (const a of aligns) {
        rows.push({
          fontId: k.fontId,
          fillId: k.fillId,
          borderId: k.borderId,
          numFmtId: numFmtIds[f],
          align: a,
        })
      }
    }
  }

  const xfsXml = rows
    .map(
      (r) =>
        `<xf numFmtId="${r.numFmtId}" fontId="${r.fontId}" fillId="${r.fillId}" borderId="${r.borderId}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="${r.align}" vertical="center"/></xf>`
    )
    .join('\n    ')

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="4">
    <numFmt numFmtId="164" formatCode="#,##0.00"/>
    <numFmt numFmtId="165" formatCode="#,##0"/>
    <numFmt numFmtId="166" formatCode="&quot;¥&quot;#,##0.00"/>
    <numFmt numFmtId="167" formatCode="0.0%"/>
  </numFmts>
  <fonts count="4">
    <font><sz val="11"/><color rgb="FF${theme.textHex}"/><name val="Microsoft YaHei"/></font>
    <font><b/><sz val="11"/><color rgb="FF${theme.headerText}"/><name val="Microsoft YaHei"/></font>
    <font><sz val="11"/><color rgb="FF${theme.inputHex}"/><name val="Microsoft YaHei"/></font>
    <font><b/><sz val="11"/><color rgb="FF${theme.textHex}"/><name val="Microsoft YaHei"/></font>
  </fonts>
  <fills count="5">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF${theme.headerBg}"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF${theme.zebraBg}"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF${theme.totalBg}"/></patternFill></fill>
  </fills>
  <borders count="3">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FF${theme.borderHex}"/></left>
      <right style="thin"><color rgb="FF${theme.borderHex}"/></right>
      <top style="thin"><color rgb="FF${theme.borderHex}"/></top>
      <bottom style="thin"><color rgb="FF${theme.borderHex}"/></bottom>
      <diagonal/>
    </border>
    <border>
      <left style="thin"><color rgb="FF${theme.borderHex}"/></left>
      <right style="thin"><color rgb="FF${theme.borderHex}"/></right>
      <top style="thin"><color rgb="FF${theme.headerBg}"/></top>
      <bottom style="double"><color rgb="FF${theme.headerBg}"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="${rows.length}">
    ${xfsXml}
  </cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`
}

const getCellStyleIndex = (
  kindIdx: number,
  fmt: ExcelNumberFormat,
  align: 'left' | 'center' | 'right'
): number => {
  const fmtIdx = ['general', 'number', 'integer', 'currency', 'percent'].indexOf(fmt)
  const alignIdx = ['left', 'center', 'right'].indexOf(align)
  return 2 + kindIdx * 15 + Math.max(0, fmtIdx) * 3 + Math.max(0, alignIdx)
}

const buildWorksheetXml = (sheet: ExcelSheetData, evaluatedRows: EvaluatedCell[][]): string => {
  const colCount = Math.max(1, sheet.headers.length)
  const colWidths = sheet.headers.map((header, cIdx) => {
    let maxLen = header.length * 1.6 + 4
    for (const row of evaluatedRows) {
      const disp = row[cIdx]?.display ?? ''
      maxLen = Math.max(maxLen, disp.length * 1.25 + 4)
    }
    return Math.min(42, Math.max(11, Math.round(maxLen)))
  })

  const colsXml = colWidths
    .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
    .join('')

  const headerCells = sheet.headers
    .map((h, cIdx) => {
      const ref = `${colIndexToLetter(cIdx)}1`
      return `<c r="${ref}" s="1" t="inlineStr"><is><t>${escapeXml(h)}</t></is></c>`
    })
    .join('')

  const bodyRowsXml = evaluatedRows
    .map((row, rIdx) => {
      const excelRow = rIdx + 2
      const zebra = rIdx % 2 === 1
      const cellsXml = row
        .map((cell, cIdx) => {
          const ref = `${colIndexToLetter(cIdx)}${excelRow}`
          const kindIdx = cell.isTotalRow ? 4 : cell.isInput ? (zebra ? 3 : 2) : zebra ? 1 : 0
          const s = getCellStyleIndex(kindIdx, cell.fmt, cell.align)
          if (cell.formula) {
            const formulaBody = escapeXml(cell.formula.replace(/^=/, ''))
            if (typeof cell.scalarValue === 'number' && Number.isFinite(cell.scalarValue)) {
              return `<c r="${ref}" s="${s}"><f>${formulaBody}</f><v>${cell.scalarValue}</v></c>`
            }
            if (typeof cell.scalarValue === 'boolean') {
              return `<c r="${ref}" s="${s}" t="b"><f>${formulaBody}</f><v>${cell.scalarValue ? 1 : 0}</v></c>`
            }
            return `<c r="${ref}" s="${s}" t="str"><f>${formulaBody}</f><v>${escapeXml(String(cell.scalarValue))}</v></c>`
          }
          if (typeof cell.scalarValue === 'number' && Number.isFinite(cell.scalarValue)) {
            return `<c r="${ref}" s="${s}"><v>${cell.scalarValue}</v></c>`
          }
          if (typeof cell.scalarValue === 'boolean') {
            return `<c r="${ref}" s="${s}" t="b"><v>${cell.scalarValue ? 1 : 0}</v></c>`
          }
          return `<c r="${ref}" s="${s}" t="inlineStr"><is><t>${escapeXml(String(cell.scalarValue))}</t></is></c>`
        })
        .join('')
      return `<row r="${excelRow}" ht="22" customHeight="1">${cellsXml}</row>`
    })
    .join('\n    ')

  const lastCol = colIndexToLetter(colCount - 1)
  const lastRow = evaluatedRows.length + 1
  const freezeXml =
    sheet.freezeHeader !== false
      ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>'
      : ''

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews>
    <sheetView workbookViewId="0">${freezeXml}</sheetView>
  </sheetViews>
  <sheetFormatPr defaultRowHeight="20"/>
  <cols>${colsXml}</cols>
  <sheetData>
    <row r="1" ht="26" customHeight="1">${headerCells}</row>
    ${bodyRowsXml}
  </sheetData>
  <autoFilter ref="A1:${lastCol}${lastRow}"/>
</worksheet>`
}

/** 将 ExcelWorkbookData 编译为标准 OOXML `.xlsx` 二进制包 */
export const buildXlsxBytes = (workbook: ExcelWorkbookData): Uint8Array => {
  const safeSheets = workbook.sheets.length > 0 ? workbook.sheets : normalizeWorkbookData({}).sheets
  const theme = EXCEL_THEMES[workbook.theme] ?? EXCEL_THEMES.executive_blue
  const now = isoNow()

  const sheetOverrides = safeSheets
    .map(
      (_, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join('\n  ')

  const sheetNodes = safeSheets
    .map((s, i) => `<sheet name="${escapeXml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
    .join('\n    ')

  const sheetRels = safeSheets
    .map(
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
    )
    .join('\n  ')

  const entries: Record<string, string | Uint8Array> = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
  <Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-package.extended-properties+xml"/>
  ${sheetOverrides}
</Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/package/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`,
    'docProps/core.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <dc:title>${escapeXml(workbook.title || '电子表格')}</dc:title>
  <dc:creator>${escapeXml(workbook.author || 'my-whale')}</dc:creator>
  <dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created>
  <dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified>
</cp:coreProperties>`,
    'docProps/app.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">
  <Application>my-whale Office</Application>
</Properties>`,
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    ${sheetNodes}
  </sheets>
</workbook>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${sheetRels}
  <Relationship Id="rId${safeSheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`,
    'xl/styles.xml': buildStylesXml(theme),
  }

  safeSheets.forEach((sheet, idx) => {
    const evaluated = evaluateSheetFormulas(sheet, safeSheets)
    entries[`xl/worksheets/sheet${idx + 1}.xml`] = buildWorksheetXml(sheet, evaluated)
  })

  return packZipEntries(entries)
}

export const buildXlsxBlob = (workbook: ExcelWorkbookData): Blob => {
  const bytes = buildXlsxBytes(workbook)
  return new Blob([Uint8Array.from(bytes)], { type: EXCEL_MIME })
}

const escapeCsvField = (text: string): string => {
  if (/[",\r\n]/.test(text)) {
    return `"${text.replaceAll('"', '""')}"`
  }
  return text
}

/** 导出当前 Sheet 为 UTF-8 BOM CSV 文本（带公式计算结果） */
export const buildCsvText = (
  sheet: ExcelSheetData,
  allSheets: ExcelSheetData[] = [sheet]
): string => {
  const evaluated = evaluateSheetFormulas(sheet, allSheets)
  const lines = [
    sheet.headers.map(escapeCsvField).join(','),
    ...evaluated.map((row) => row.map((c) => escapeCsvField(c.display)).join(',')),
  ]
  return `\uFEFF${lines.join('\r\n')}`
}
