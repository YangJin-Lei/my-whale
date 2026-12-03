---
name: xlsx-design
description: Production spreadsheet architecture, formula-first calculation integrity, multi-sheet modeling, and financial formatting standards for my-whale Excel workbooks.
---

# XLSX Design Skill

## 1. Formula-First Calculation Integrity
- **NEVER Hardcode Derived Values**: Any total, subtotal, average, variance, ratio, growth rate, count, or conditional grade MUST use native Excel formulas (`=SUM(...)`, `=AVERAGE(...)`, `=MIN(...)`, `=MAX(...)`, `=COUNT(...)`, `=IF(...)`, cell arithmetic like `=B2*C2` or `=(C2-B2)/B2`).
- **Standard Cell Addressing**: Column letters (`A, B, C...`) start at col index 0; Row `1` is the header row (`headers`), and data row `0` is Excel Row `2`. Verify every row/column coordinate before writing formulas.
- **Clean Formula Syntax**: Keep formulas standard (`=SUM(B2:B6)`, `=IF(D2>0,"达标","待跟进")`) so both the built-in preview evaluator and Microsoft Excel / WPS calculate identically.

## 2. Workbook & Sheet Architecture
- **Multi-Sheet Clarity**: For multi-dimensional requests (budgets, financial models, KPI trackers, project plans), organize into focused tabs such as `汇总看板` (Summary) + `明细数据` (Details), keeping each sheet name `<= 24` chars and free of `[]:*?/\`.
- **Single-Row Header Discipline**: Put clean, descriptive column headers in `headers`, freeze the header row (`freezeHeader: true`), and keep each column semantically uniform (text label, currency, integer, percentage, or formula).

## 3. Visual Hierarchy & Formatting Standards
- **Industry Color Convention**:
  - Mark hardcoded input / assumption cells (`input: true`) so they render in deep blue text;
  - Mark formula cells automatically in crisp black text;
  - Mark summary/total rows via `totalRowIndices` (0-based indices into `rows`) for bold typography, tinted fill, and top/bottom accounting rules.
- **Explicit Number Formats**: Assign `columnFormats` or cell `fmt` (`currency`, `percent`, `integer`, `number`, `general`) carefully so amounts display `¥1,234.56` and rates display `12.5%` instead of raw decimals like `0.125`.
