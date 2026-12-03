---
name: xlsx-design
description: Adaptive, user-intent-first spreadsheet architecture covering workbook archetypes, formula-first calculation integrity, coordinate precision, and formatting standards.
---

# XLSX Design Skill

## 0. Priority Contract (User Intent First)
1. **Explicit User Overrides Win**: If the user specifies single-sheet vs multi-sheet layout, exact column names, fixed literal numbers, or simplified structure, follow the user's request unconditionally.
2. **Smart Defaults When Unspecified**: Choose the cleanest workbook archetype matching the user's task.
3. **Output Language**: Write workbook title, sheet names, headers, and text labels in the user's language.

## 1. Adaptive Workbook Archetypes
Match structure complexity to real user needs—do not over-engineer simple lists or under-build financial models:
- **Financial / Budget / KPI Models**: Split into focused tabs (e.g., `汇总看板` + `明细数据`), link summary cells across sheets (`明细数据!D8`), mark raw assumptions with `{ "v": ..., "input": true }` (renders blue), keep formula cells black, highlight totals via `totalRowIndices`, and assign explicit `currency` / `percent` formats.
- **Simple Trackers / Checklists / Schedules / Rosters**: Keep as a single clean sheet (`freezeHeader: true`); do NOT force unnecessary summary tabs or artificial math columns when no calculation is needed.
- **Analytical / Comparison Tables**: Include derived formula columns (variance `=C2-B2`, growth `=IF(B2=0,0,(C2-B2)/B2)`, share `=B2/$B$8`, or threshold tags `=IF(D2>=1,"达标","待提升")`).

## 2. Formula Integrity & Coordinate Discipline
- **Formula-First for Derived Values**: Any total, subtotal, average, min/max, count, ratio, or conditional label MUST use native Excel formulas starting with `=`. Never hardcode derived results.
- **Supported Native Functions & Syntax**: `SUM`, `AVERAGE`/`AVG`, `MIN`, `MAX`, `COUNT`, `COUNTA`, `ROUND(x,n)`, `ABS`, `IF(cond,t,f)`, arithmetic (`+ - * /`), comparisons (`= <> > >= < <=`), ranges (`B2:B8`), and cross-sheet refs (`Sheet2!B2` or `'销售明细'!C4`).
- **Exact Row/Column Mapping**: Column index 0 = `A`, 1 = `B`, 2 = `C`; `headers` is always Excel **Row 1**; `rows[0]` is Excel **Row 2**; `rows[k]` is Excel **Row `k + 2`**. Double-check every row index before writing formulas or `totalRowIndices` (0-based index into `rows`).

## 3. Clean Schema & Visual Formatting
- **Sheet Names**: Unique, `<= 24` chars, free of `\ / * ? : [ ]`.
- **Consistent Column Semantics**: Align each column with `columnFormats` (`general`, `number`, `integer`, `currency`, `percent`). Keep raw numeric ratios as decimals (`0.125` with `percent` → `12.5%`, not `12.5` with `%` text) so formulas calculate cleanly.
- **Theme Selection**: Pick `emerald_finance` for accounting/budgets, `executive_blue` for business operations, or `slate_modern` for minimalist rosters/schedules.
