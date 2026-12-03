import clsx from 'clsx'
import { useEffect, useMemo, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { EXCEL_THEMES, type ExcelWorkbookData } from '../../services/office/types.js'
import {
  colIndexToLetter,
  evaluateSheetFormulas,
  unpackExcelCell,
} from '../../services/office/xlsxGenerator.js'
import styles from './ExcelCanvas.module.css'

/** 右侧电子表格交互预览组件（公式栏编辑 + 多 Sheet 切换 + 原生公式求值高亮） */
export const ExcelCanvas = ({
  workbook,
  selectedSheetIndex,
  onSelectSheet,
  onCellChange,
  onHeaderChange,
  onAddRow,
  onAddSheet,
}: {
  workbook: ExcelWorkbookData
  selectedSheetIndex: number
  onSelectSheet: (index: number) => void
  onCellChange: (sheetIndex: number, rowIndex: number, colIndex: number, rawValue: string) => void
  onHeaderChange?: (sheetIndex: number, colIndex: number, value: string) => void
  onAddRow: (sheetIndex: number) => void
  onAddSheet: () => void
}) => {
  const t = useTranslate()
  const safeSheetIdx = Math.max(0, Math.min(selectedSheetIndex, workbook.sheets.length - 1))
  const sheet = workbook.sheets[safeSheetIdx] ?? workbook.sheets[0]
  const theme = EXCEL_THEMES[workbook.theme] ?? EXCEL_THEMES.executive_blue

  const [selectedCell, setSelectedCell] = useState<{ row: number; col: number }>({
    row: 0,
    col: 0,
  })
  const [formulaDraft, setFormulaDraft] = useState('')

  const evaluatedRows = useMemo(
    () => (sheet ? evaluateSheetFormulas(sheet, workbook.sheets) : []),
    [sheet, workbook.sheets]
  )

  useEffect(() => {
    if (!sheet) {
      return
    }
    const maxRow = Math.max(0, sheet.rows.length - 1)
    const maxCol = Math.max(0, sheet.headers.length - 1)
    const r = Math.min(selectedCell.row, maxRow)
    const c = Math.min(selectedCell.col, maxCol)
    if (selectedCell.row === -1) {
      setFormulaDraft(sheet.headers[c] ?? '')
      return
    }
    const cell = sheet.rows[r]?.[c]
    const unpacked = unpackExcelCell(cell)
    setFormulaDraft(unpacked.f ?? (unpacked.v === null ? '' : String(unpacked.v)))
  }, [sheet, selectedCell.row, selectedCell.col])

  if (!sheet) {
    return null
  }

  const activeCol = Math.max(0, Math.min(selectedCell.col, sheet.headers.length - 1))
  const isHeaderRow = selectedCell.row === -1
  const activeRef = isHeaderRow
    ? `${colIndexToLetter(activeCol)}1`
    : `${colIndexToLetter(activeCol)}${selectedCell.row + 2}`

  const commitFormulaDraft = () => {
    if (isHeaderRow) {
      onHeaderChange?.(safeSheetIdx, activeCol, formulaDraft)
    } else if (selectedCell.row < sheet.rows.length) {
      onCellChange(safeSheetIdx, selectedCell.row, activeCol, formulaDraft)
    }
  }

  return (
    <div className={styles.wrap}>
      <div className={styles.formulaBar}>
        <span className={styles.cellRefBadge}>{activeRef}</span>
        <span className={styles.fxLabel}>fx</span>
        <input
          type="text"
          className={styles.formulaInput}
          value={formulaDraft}
          onChange={(e) => setFormulaDraft(e.target.value)}
          onBlur={commitFormulaDraft}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              commitFormulaDraft()
            }
          }}
        />
      </div>

      <div className={styles.gridScroll}>
        <table className={styles.gridTable}>
          <thead>
            <tr>
              <th className={styles.cornerCell} />
              {sheet.headers.map((_, cIdx) => (
                <th key={cIdx} className={styles.colLetterCell}>
                  {colIndexToLetter(cIdx)}
                </th>
              ))}
            </tr>
            <tr>
              <th className={styles.rowNumHeader}>1</th>
              {sheet.headers.map((header, cIdx) => (
                <th
                  key={cIdx}
                  className={clsx(
                    styles.headerCell,
                    selectedCell.row === -1 && activeCol === cIdx && styles.cellSelected
                  )}
                  style={{
                    background: `#${theme.headerBg}`,
                    color: `#${theme.headerText}`,
                    borderColor: `#${theme.borderHex}`,
                  }}
                  onClick={() => setSelectedCell({ row: -1, col: cIdx })}
                >
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {evaluatedRows.map((row, rIdx) => (
              <tr key={rIdx}>
                <td className={styles.rowNumCell}>{rIdx + 2}</td>
                {row.map((cell, cIdx) => {
                  const isSel = selectedCell.row === rIdx && activeCol === cIdx
                  const bgHex = cell.isTotalRow
                    ? `#${theme.totalBg}`
                    : rIdx % 2 === 1
                      ? `#${theme.zebraBg}`
                      : '#ffffff'
                  const textColor = cell.isInput ? `#${theme.inputHex}` : `#${theme.textHex}`
                  return (
                    <td
                      key={cIdx}
                      className={clsx(
                        styles.dataCell,
                        cell.bold && styles.dataCellBold,
                        isSel && styles.cellSelected
                      )}
                      style={{
                        background: bgHex,
                        color: textColor,
                        textAlign: cell.align,
                        borderColor: `#${theme.borderHex}`,
                      }}
                      title={cell.formula ?? cell.display}
                      onClick={() => setSelectedCell({ row: rIdx, col: cIdx })}
                    >
                      {cell.display}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className={styles.sheetBar}>
        <div className={styles.sheetTabs}>
          {workbook.sheets.map((s, idx) => (
            <button
              key={s.id}
              type="button"
              className={clsx(styles.sheetTab, idx === safeSheetIdx && styles.sheetTabActive)}
              onClick={() => {
                setSelectedCell({ row: 0, col: 0 })
                onSelectSheet(idx)
              }}
            >
              {s.name}
            </button>
          ))}
          <button type="button" className={styles.sheetActionBtn} onClick={onAddSheet}>
            + {t('officeExcelAddSheet')}
          </button>
        </div>
        <button
          type="button"
          className={styles.sheetActionBtn}
          onClick={() => onAddRow(safeSheetIdx)}
        >
          + {t('officeExcelAddRow')}
        </button>
      </div>
    </div>
  )
}
