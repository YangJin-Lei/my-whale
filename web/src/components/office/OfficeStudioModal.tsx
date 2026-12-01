import clsx from 'clsx'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useIsMobile } from '../../app/viewport.js'
import { useTranslate } from '../../i18n/index.js'
import { exportBlobFile } from '../../services/fileExport.js'
import {
  generateSlideDeckWithAi,
  generateWordDocWithAi,
  refineSlideWithAi,
  refineWordDocWithAi,
} from '../../services/office/aiGenerator.js'
import { buildDocxBlob } from '../../services/office/docxGenerator.js'
import { buildPptxBlob, normalizeHexColor } from '../../services/office/pptxGenerator.js'
import {
  SLIDE_THEMES,
  WORD_THEMES,
  type SlideCard,
  type SlideCardStyle,
  type SlideCustomBlock,
  type SlideLayout,
  type SlideMetric,
  type SlideStyleOverride,
  type SlideTable,
  type SlideThemeId,
  type SlideTimelineStep,
  type WordDocType,
  type WordThemeId,
} from '../../services/office/types.js'
import { sanitizeFilename } from '../../services/office/xml.js'
import { useSettings } from '../../services/settings.js'
import { IconButton } from '../base/IconButton.js'
import {
  IconCloseOutline16,
  IconDocumentOutline16,
  IconDownloadOutline16,
  IconSlidesOutline16,
} from '../base/icons.js'
import { showToast } from '../base/toastState.js'
import { Markdown } from '../markdown/Markdown.js'
import { ensureApiKey } from '../settings/settingsDialogState.js'
import {
  addSlideAfterCurrent,
  closeOfficeStudio,
  deleteCurrentSlide,
  duplicateCurrentSlide,
  moveCurrentSlide,
  replaceCurrentSlideWithUndo,
  selectSlide,
  setDeckData,
  setDeckTheme,
  setOfficeTab,
  undoCurrentSlide,
  updateCurrentSlide,
  useOfficeStudio,
} from './officeStudioState.js'
import { SlideCanvas } from './SlideCanvas.js'
import styles from './OfficeStudio.module.css'

const LAYOUT_LIST: Array<{ id: SlideLayout; labelKey: string }> = [
  { id: 'cover', labelKey: 'officeLayoutCover' },
  { id: 'agenda', labelKey: 'officeLayoutAgenda' },
  { id: 'bullets', labelKey: 'officeLayoutBullets' },
  { id: 'two_column', labelKey: 'officeLayoutTwoColumn' },
  { id: 'cards', labelKey: 'officeLayoutCards' },
  { id: 'metrics', labelKey: 'officeLayoutMetrics' },
  { id: 'table', labelKey: 'officeLayoutTable' },
  { id: 'timeline', labelKey: 'officeLayoutTimeline' },
  { id: 'quote', labelKey: 'officeLayoutQuote' },
  { id: 'custom', labelKey: 'officeLayoutCustom' },
  { id: 'closing', labelKey: 'officeLayoutClosing' },
]

const serializeCards = (cards?: SlideCard[]): string =>
  (cards ?? []).map((c) => `${c.title} | ${c.body}`).join('\n')

const parseCards = (text: string): SlideCard[] =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [title, ...rest] = line.split('|')
      return { title: title.trim(), body: rest.join('|').trim() }
    })

const serializeMetrics = (metrics?: SlideMetric[]): string =>
  (metrics ?? [])
    .map((m) => [m.value, m.label, m.detail ?? ''].filter(Boolean).join(' | '))
    .join('\n')

const parseMetrics = (text: string): SlideMetric[] =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const parts = line.split('|').map((s) => s.trim())
      return {
        value: parts[0] || '-',
        label: parts[1] || '-',
        detail: parts[2] || undefined,
      }
    })

const serializeTimeline = (steps?: SlideTimelineStep[]): string =>
  (steps ?? []).map((st) => `${st.step} | ${st.title} | ${st.detail}`).join('\n')

const parseTimeline = (text: string): SlideTimelineStep[] =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, i) => {
      const parts = line.split('|').map((s) => s.trim())
      return {
        step: parts[0] || `阶段 ${i + 1}`,
        title: parts[1] || '',
        detail: parts[2] || '',
      }
    })

const serializeTable = (table?: SlideTable): string => {
  if (!table) {
    return ''
  }
  return [table.headers.join(' | '), ...table.rows.map((r) => r.join(' | '))].join('\n')
}

const parseTable = (text: string): SlideTable => {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  if (lines.length === 0) {
    return { headers: ['列 1', '列 2'], rows: [] }
  }
  const splitRow = (line: string) => line.split('|').map((c) => c.trim())
  return { headers: splitRow(lines[0]), rows: lines.slice(1).map(splitRow) }
}

const toInputHex = (hex6: string | undefined, fallback: string): string =>
  `#${(normalizeHexColor(hex6) ?? fallback).toLowerCase()}`

/** Claude Artifacts 风格右侧分屏 / 全屏可展开文档工坊 */
export const OfficeStudioModal = () => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const locale = useSettings((s) => s.locale)
  const open = useOfficeStudio((s) => s.open)
  const activeTab = useOfficeStudio((s) => s.activeTab)
  const referenceSourceText = useOfficeStudio((s) => s.referenceSourceText)
  const deck = useOfficeStudio((s) => s.deck)
  const selectedSlideIndex = useOfficeStudio((s) => s.selectedSlideIndex)
  const slideUndoHistory = useOfficeStudio((s) => s.slideUndoHistory)
  const wordTitle = useOfficeStudio((s) => s.wordTitle)
  const wordSubtitle = useOfficeStudio((s) => s.wordSubtitle)
  const wordAuthor = useOfficeStudio((s) => s.wordAuthor)
  const wordTheme = useOfficeStudio((s) => s.wordTheme)
  const wordDocType = useOfficeStudio((s) => s.wordDocType)
  const wordMarkdown = useOfficeStudio((s) => s.wordMarkdown)
  const wordIncludeHeaderFooter = useOfficeStudio((s) => s.wordIncludeHeaderFooter)

  const [expanded, setExpanded] = useState(false)
  const [showInspector, setShowInspector] = useState(false)
  const [pptScope, setPptScope] = useState<'slide' | 'deck'>('slide')
  const [pptInstruction, setPptInstruction] = useState('')
  const [pptSlideCount, setPptSlideCount] = useState(10)
  const [wordScope, setWordScope] = useState<'edit' | 'new'>('edit')
  const [wordInstruction, setWordInstruction] = useState('')
  const [wordView, setWordView] = useState<'preview' | 'edit' | 'split'>('preview')
  const [generating, setGenerating] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [customJsonDraft, setCustomJsonDraft] = useState('')
  const abortRef = useRef<AbortController | null>(null)

  const currentSlide = deck.slides[selectedSlideIndex] ?? deck.slides[0]
  const activePalette = SLIDE_THEMES[deck.theme] ?? SLIDE_THEMES.ocean_pro
  const activeWordTheme = WORD_THEMES[wordTheme]
  const canUndoSlide = Boolean(currentSlide && (slideUndoHistory[currentSlide.id]?.length ?? 0) > 0)

  useEffect(() => {
    if (currentSlide?.layout === 'custom') {
      setCustomJsonDraft(JSON.stringify(currentSlide.blocks ?? [], null, 2))
    }
  }, [currentSlide?.id, currentSlide?.layout, currentSlide?.blocks])

  useEffect(() => {
    if (!open || !expanded) {
      return
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setExpanded(false)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, expanded])

  useEffect(
    () => () => {
      abortRef.current?.abort()
    },
    []
  )

  if (!open) {
    return null
  }

  const handleStopAi = () => {
    abortRef.current?.abort()
    abortRef.current = null
    setGenerating(false)
  }

  const patchCurrentStyle = (stylePatch: Partial<SlideStyleOverride>) => {
    if (!currentSlide) {
      return
    }
    updateCurrentSlide({
      style: { ...currentSlide.style, ...stylePatch },
    })
  }

  const handlePptPromptSubmit = async () => {
    if (!ensureApiKey()) {
      return
    }
    const promptText = pptInstruction.trim()
    if (pptScope === 'slide' && !promptText) {
      return
    }
    const controller = new AbortController()
    abortRef.current = controller
    setGenerating(true)
    try {
      if (pptScope === 'slide') {
        const nextSlide = await refineSlideWithAi({
          deck,
          slideIndex: selectedSlideIndex,
          instruction: promptText,
          locale,
          signal: controller.signal,
        })
        replaceCurrentSlideWithUndo(nextSlide)
        setPptInstruction('')
        showToast({ key: 'officeSlideReviseDone' })
      } else {
        const topic = promptText || deck.title
        const nextDeck = await generateSlideDeckWithAi({
          topic,
          slideCount: pptSlideCount,
          theme: deck.theme,
          locale,
          referenceText: promptText ? undefined : referenceSourceText,
          signal: controller.signal,
        })
        setDeckData(nextDeck)
        setPptInstruction('')
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        const msg = error instanceof Error ? error.message : String(error)
        showToast(msg)
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null
      }
      setGenerating(false)
    }
  }

  const handleWordPromptSubmit = async () => {
    if (!ensureApiKey()) {
      return
    }
    const promptText = wordInstruction.trim()
    if (wordScope === 'edit' && !promptText) {
      return
    }
    const controller = new AbortController()
    abortRef.current = controller
    setGenerating(true)
    try {
      if (wordScope === 'edit') {
        const revised = await refineWordDocWithAi({
          title: wordTitle,
          markdown: wordMarkdown,
          instruction: promptText,
          locale,
          signal: controller.signal,
          onPartial: (partial) => useOfficeStudio.setState({ wordMarkdown: partial }),
        })
        useOfficeStudio.setState({ wordTitle: revised.title, wordMarkdown: revised.markdown })
        setWordInstruction('')
        showToast({ key: 'officeWordReviseDone' })
      } else {
        const topic = promptText || wordTitle
        const result = await generateWordDocWithAi({
          topic,
          docType: wordDocType,
          locale,
          referenceText: promptText ? undefined : referenceSourceText,
          signal: controller.signal,
          onPartial: (partial) => useOfficeStudio.setState({ wordMarkdown: partial }),
        })
        useOfficeStudio.setState({ wordTitle: result.title, wordMarkdown: result.markdown })
        setWordInstruction('')
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        const msg = error instanceof Error ? error.message : String(error)
        showToast(msg)
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null
      }
      setGenerating(false)
    }
  }

  const handleExport = async () => {
    if (exporting) {
      return
    }
    setExporting(true)
    try {
      if (activeTab === 'ppt') {
        const filename = `${sanitizeFilename(deck.title, 'presentation')}.pptx`
        const blob = buildPptxBlob(deck)
        await exportBlobFile(filename, blob)
        showToast({ key: 'officeExportDone', params: { filename } })
      } else {
        const filename = `${sanitizeFilename(wordTitle, 'document')}.docx`
        const blob = buildDocxBlob(wordMarkdown, {
          title: wordTitle,
          subtitle: wordSubtitle,
          author: wordAuthor,
          theme: wordTheme,
          includeTitleBlock: true,
          includeHeaderFooter: wordIncludeHeaderFooter,
        })
        await exportBlobFile(filename, blob)
        showToast({ key: 'officeExportDone', params: { filename } })
      }
    } catch {
      showToast({ key: 'officeExportFailed' })
    } finally {
      setExporting(false)
    }
  }

  const paneNode = (
    <aside
      className={clsx(styles.pane, expanded && !isMobile && styles.paneExpanded)}
      aria-label={t('officeStudio')}
    >
      <div className={styles.topBar}>
        <div className={styles.brandRow}>
          <div className={styles.tabs}>
            <button
              type="button"
              className={clsx(styles.tabBtn, activeTab === 'ppt' && styles.tabActive)}
              onClick={() => setOfficeTab('ppt')}
            >
              <IconSlidesOutline16 />
              <span>{t('officeTabPpt')}</span>
            </button>
            <button
              type="button"
              className={clsx(styles.tabBtn, activeTab === 'word' && styles.tabActive)}
              onClick={() => setOfficeTab('word')}
            >
              <IconDocumentOutline16 />
              <span>{t('officeTabWord')}</span>
            </button>
          </div>
        </div>

        <div className={styles.topActions}>
          {activeTab === 'ppt' ? (
            <>
              <div className={styles.swatches}>
                {(Object.keys(SLIDE_THEMES) as SlideThemeId[]).map((id) => {
                  const p = SLIDE_THEMES[id]
                  const label = locale === 'zh-CN' ? p.nameZh : p.nameEn
                  return (
                    <button
                      key={id}
                      type="button"
                      title={label}
                      aria-label={label}
                      className={clsx(styles.swatch, deck.theme === id && styles.swatchActive)}
                      style={{ background: `#${p.primary}` }}
                      onClick={() => setDeckTheme(id)}
                    />
                  )
                })}
              </div>
              <button
                type="button"
                className={clsx(styles.pillToggle, showInspector && styles.pillToggleActive)}
                onClick={() => setShowInspector((v) => !v)}
              >
                {t('officeToggleInspector')}
              </button>
            </>
          ) : null}

          <button
            type="button"
            className={styles.exportBtn}
            disabled={exporting}
            onClick={() => void handleExport()}
          >
            <IconDownloadOutline16 />
            <span>{activeTab === 'ppt' ? t('officeExportPptx') : t('officeExportDocx')}</span>
          </button>

          {!isMobile ? (
            <button
              type="button"
              className={styles.pillToggle}
              onClick={() => setExpanded((v) => !v)}
            >
              {expanded ? t('officeDockPane') : t('officeExpandPane')}
            </button>
          ) : null}

          <IconButton
            tone="primary"
            icon={<IconCloseOutline16 />}
            aria-label={t('close')}
            onClick={() => {
              setExpanded(false)
              closeOfficeStudio()
            }}
          />
        </div>
      </div>

      {activeTab === 'ppt' ? (
        <>
          <div className={styles.bodyArea}>
            <div className={styles.mainColumn}>
              <div className={styles.stageHeader}>
                <div className={styles.miniBtnRow}>
                  <button
                    type="button"
                    className={styles.miniBtn}
                    onClick={() => addSlideAfterCurrent('bullets')}
                  >
                    + {t('officeAddSlide')}
                  </button>
                  <button
                    type="button"
                    className={styles.miniBtn}
                    disabled={selectedSlideIndex === 0}
                    onClick={() => selectSlide(selectedSlideIndex - 1)}
                  >
                    ‹
                  </button>
                  <span className={styles.thumbLabel}>
                    {selectedSlideIndex + 1} / {deck.slides.length}
                  </span>
                  <button
                    type="button"
                    className={styles.miniBtn}
                    disabled={selectedSlideIndex >= deck.slides.length - 1}
                    onClick={() => selectSlide(selectedSlideIndex + 1)}
                  >
                    ›
                  </button>
                </div>
                <div className={styles.miniBtnRow}>
                  <button
                    type="button"
                    className={styles.miniBtn}
                    disabled={selectedSlideIndex === 0}
                    onClick={() => moveCurrentSlide(-1)}
                  >
                    {t('officeMoveUp')}
                  </button>
                  <button
                    type="button"
                    className={styles.miniBtn}
                    disabled={selectedSlideIndex >= deck.slides.length - 1}
                    onClick={() => moveCurrentSlide(1)}
                  >
                    {t('officeMoveDown')}
                  </button>
                  <button type="button" className={styles.miniBtn} onClick={duplicateCurrentSlide}>
                    {t('officeDuplicateSlide')}
                  </button>
                  <button
                    type="button"
                    className={styles.miniBtn}
                    disabled={deck.slides.length <= 1}
                    onClick={deleteCurrentSlide}
                  >
                    {t('officeDeleteSlide')}
                  </button>
                </div>
              </div>

              <div className={styles.stageScroll}>
                {currentSlide ? (
                  <div className={styles.stageFrame}>
                    <SlideCanvas
                      slide={currentSlide}
                      deck={deck}
                      index={selectedSlideIndex}
                      total={deck.slides.length}
                    />
                  </div>
                ) : null}

                {currentSlide?.notes ? (
                  <div className={styles.notesPreview}>
                    <strong>{t('officeSlideNotes')}: </strong>
                    {currentSlide.notes}
                  </div>
                ) : null}
              </div>

              <div className={styles.filmstrip}>
                {deck.slides.map((slide, idx) => (
                  <button
                    key={slide.id}
                    type="button"
                    className={clsx(
                      styles.thumbItem,
                      idx === selectedSlideIndex && styles.thumbActive
                    )}
                    onClick={() => selectSlide(idx)}
                  >
                    <SlideCanvas
                      slide={slide}
                      deck={deck}
                      index={idx}
                      total={deck.slides.length}
                      compact
                    />
                    <div className={styles.thumbLabel}>
                      {idx + 1}. {slide.title}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {showInspector && currentSlide ? (
              <div className={styles.inspector}>
                <div className={styles.field}>
                  <span className={styles.fieldLabel}>{t('officeSlideLayout')}</span>
                  <select
                    className={styles.fieldInput}
                    value={currentSlide.layout}
                    onChange={(e) => updateCurrentSlide({ layout: e.target.value as SlideLayout })}
                  >
                    {LAYOUT_LIST.map((item) => (
                      <option key={item.id} value={item.id}>
                        {t(item.labelKey as Parameters<typeof t>[0])}
                      </option>
                    ))}
                  </select>
                </div>

                <div className={styles.styleSection}>
                  <div className={styles.styleHead}>
                    <span className={styles.fieldLabel}>{t('officeStyleGroup')}</span>
                    <button
                      type="button"
                      className={styles.miniBtn}
                      onClick={() => updateCurrentSlide({ style: undefined })}
                    >
                      {t('officeStyleReset')}
                    </button>
                  </div>
                  <div className={styles.colorRow}>
                    <label className={styles.colorChip}>
                      <span>{t('officeStyleBg')}</span>
                      <input
                        type="color"
                        className={styles.colorInput}
                        value={toInputHex(
                          currentSlide.style?.bgColor,
                          currentSlide.layout === 'cover' || currentSlide.layout === 'closing'
                            ? activePalette.coverBg
                            : activePalette.bg
                        )}
                        onChange={(e) =>
                          patchCurrentStyle({ bgColor: normalizeHexColor(e.target.value) })
                        }
                      />
                    </label>
                    <label className={styles.colorChip}>
                      <span>{t('officeStylePrimary')}</span>
                      <input
                        type="color"
                        className={styles.colorInput}
                        value={toInputHex(currentSlide.style?.primaryColor, activePalette.primary)}
                        onChange={(e) =>
                          patchCurrentStyle({ primaryColor: normalizeHexColor(e.target.value) })
                        }
                      />
                    </label>
                    <label className={styles.colorChip}>
                      <span>{t('officeStyleText')}</span>
                      <input
                        type="color"
                        className={styles.colorInput}
                        value={toInputHex(
                          currentSlide.style?.textColor,
                          currentSlide.layout === 'cover' || currentSlide.layout === 'closing'
                            ? activePalette.coverText
                            : activePalette.text
                        )}
                        onChange={(e) =>
                          patchCurrentStyle({ textColor: normalizeHexColor(e.target.value) })
                        }
                      />
                    </label>
                  </div>
                  <div className={styles.styleGrid}>
                    <select
                      className={styles.fieldInput}
                      aria-label={t('officeStyleAlign')}
                      value={currentSlide.style?.align ?? 'left'}
                      onChange={(e) =>
                        patchCurrentStyle({
                          align: e.target.value as SlideStyleOverride['align'],
                        })
                      }
                    >
                      <option value="left">{t('officeStyleAlign')}: L</option>
                      <option value="center">{t('officeStyleAlign')}: C</option>
                      <option value="right">{t('officeStyleAlign')}: R</option>
                    </select>
                    <select
                      className={styles.fieldInput}
                      aria-label={t('officeStyleTitleSize')}
                      value={currentSlide.style?.titleScale ?? 'md'}
                      onChange={(e) =>
                        patchCurrentStyle({
                          titleScale: e.target.value as SlideStyleOverride['titleScale'],
                        })
                      }
                    >
                      <option value="sm">{t('officeStyleTitleSize')}: S</option>
                      <option value="md">{t('officeStyleTitleSize')}: M</option>
                      <option value="lg">{t('officeStyleTitleSize')}: L</option>
                    </select>
                    <select
                      className={styles.fieldInput}
                      aria-label={t('officeStyleCardLook')}
                      value={currentSlide.style?.cardStyle ?? 'solid'}
                      onChange={(e) =>
                        patchCurrentStyle({
                          cardStyle: e.target.value as SlideCardStyle,
                        })
                      }
                    >
                      <option value="solid">Solid</option>
                      <option value="outlined">Outlined</option>
                      <option value="soft">Soft</option>
                      <option value="minimal">Minimal</option>
                    </select>
                    <select
                      className={styles.fieldInput}
                      aria-label={t('officeStyleColumns')}
                      value={String(currentSlide.style?.columnsCount ?? '')}
                      onChange={(e) =>
                        patchCurrentStyle({
                          columnsCount: e.target.value
                            ? (Number(e.target.value) as 1 | 2 | 3)
                            : undefined,
                        })
                      }
                    >
                      <option value="">{t('officeStyleColumns')}: Auto</option>
                      <option value="1">1 Col</option>
                      <option value="2">2 Cols</option>
                      <option value="3">3 Cols</option>
                    </select>
                  </div>
                </div>

                <div className={styles.field}>
                  <span className={styles.fieldLabel}>{t('officeSlideTitle')}</span>
                  <input
                    type="text"
                    className={styles.fieldInput}
                    value={currentSlide.title}
                    onChange={(e) => updateCurrentSlide({ title: e.target.value })}
                  />
                </div>

                <div className={styles.field}>
                  <span className={styles.fieldLabel}>{t('officeSlideSubtitle')}</span>
                  <input
                    type="text"
                    className={styles.fieldInput}
                    value={currentSlide.subtitle ?? ''}
                    onChange={(e) => updateCurrentSlide({ subtitle: e.target.value })}
                  />
                </div>

                <div className={styles.field}>
                  <span className={styles.fieldLabel}>{t('officeSlideSection')}</span>
                  <input
                    type="text"
                    className={styles.fieldInput}
                    value={currentSlide.sectionLabel ?? ''}
                    onChange={(e) => updateCurrentSlide({ sectionLabel: e.target.value })}
                  />
                </div>

                {(currentSlide.layout === 'bullets' ||
                  currentSlide.layout === 'agenda' ||
                  currentSlide.layout === 'metrics') && (
                  <div className={styles.field}>
                    <span className={styles.fieldLabel}>{t('officeSlideBullets')}</span>
                    <textarea
                      className={styles.fieldTextarea}
                      value={(currentSlide.bullets ?? []).join('\n')}
                      onChange={(e) =>
                        updateCurrentSlide({
                          bullets: e.target.value
                            .split('\n')
                            .map((s) => s.trim())
                            .filter(Boolean),
                        })
                      }
                    />
                  </div>
                )}

                {currentSlide.layout === 'two_column' && (
                  <>
                    <div className={styles.field}>
                      <span className={styles.fieldLabel}>{t('officeSlideColumnsLeft')}</span>
                      <input
                        type="text"
                        className={styles.fieldInput}
                        value={currentSlide.columns?.[0].heading ?? ''}
                        onChange={(e) => {
                          const right = currentSlide.columns?.[1] ?? {
                            heading: '右侧',
                            items: [],
                          }
                          updateCurrentSlide({
                            columns: [
                              {
                                heading: e.target.value,
                                items: currentSlide.columns?.[0].items ?? [],
                              },
                              right,
                            ],
                          })
                        }}
                      />
                      <textarea
                        className={styles.fieldTextarea}
                        value={(currentSlide.columns?.[0].items ?? []).join('\n')}
                        onChange={(e) => {
                          const right = currentSlide.columns?.[1] ?? {
                            heading: '右侧',
                            items: [],
                          }
                          updateCurrentSlide({
                            columns: [
                              {
                                heading: currentSlide.columns?.[0].heading ?? '左侧',
                                items: e.target.value
                                  .split('\n')
                                  .map((s) => s.trim())
                                  .filter(Boolean),
                              },
                              right,
                            ],
                          })
                        }}
                      />
                    </div>
                    <div className={styles.field}>
                      <span className={styles.fieldLabel}>{t('officeSlideColumnsRight')}</span>
                      <input
                        type="text"
                        className={styles.fieldInput}
                        value={currentSlide.columns?.[1].heading ?? ''}
                        onChange={(e) => {
                          const left = currentSlide.columns?.[0] ?? {
                            heading: '左侧',
                            items: [],
                          }
                          updateCurrentSlide({
                            columns: [
                              left,
                              {
                                heading: e.target.value,
                                items: currentSlide.columns?.[1].items ?? [],
                              },
                            ],
                          })
                        }}
                      />
                      <textarea
                        className={styles.fieldTextarea}
                        value={(currentSlide.columns?.[1].items ?? []).join('\n')}
                        onChange={(e) => {
                          const left = currentSlide.columns?.[0] ?? {
                            heading: '左侧',
                            items: [],
                          }
                          updateCurrentSlide({
                            columns: [
                              left,
                              {
                                heading: currentSlide.columns?.[1].heading ?? '右侧',
                                items: e.target.value
                                  .split('\n')
                                  .map((s) => s.trim())
                                  .filter(Boolean),
                              },
                            ],
                          })
                        }}
                      />
                    </div>
                  </>
                )}

                {currentSlide.layout === 'cards' && (
                  <div className={styles.field}>
                    <span className={styles.fieldLabel}>{t('officeSlideCards')}</span>
                    <textarea
                      className={styles.fieldTextarea}
                      value={serializeCards(currentSlide.cards)}
                      onChange={(e) => updateCurrentSlide({ cards: parseCards(e.target.value) })}
                    />
                  </div>
                )}

                {currentSlide.layout === 'metrics' && (
                  <div className={styles.field}>
                    <span className={styles.fieldLabel}>{t('officeSlideMetrics')}</span>
                    <textarea
                      className={styles.fieldTextarea}
                      value={serializeMetrics(currentSlide.metrics)}
                      onChange={(e) =>
                        updateCurrentSlide({ metrics: parseMetrics(e.target.value) })
                      }
                    />
                  </div>
                )}

                {currentSlide.layout === 'timeline' && (
                  <div className={styles.field}>
                    <span className={styles.fieldLabel}>{t('officeSlideTimeline')}</span>
                    <textarea
                      className={styles.fieldTextarea}
                      value={serializeTimeline(currentSlide.timeline)}
                      onChange={(e) =>
                        updateCurrentSlide({ timeline: parseTimeline(e.target.value) })
                      }
                    />
                  </div>
                )}

                {currentSlide.layout === 'table' && (
                  <div className={styles.field}>
                    <span className={styles.fieldLabel}>{t('officeSlideTable')}</span>
                    <textarea
                      className={styles.fieldTextarea}
                      value={serializeTable(currentSlide.table)}
                      onChange={(e) => updateCurrentSlide({ table: parseTable(e.target.value) })}
                    />
                  </div>
                )}

                {currentSlide.layout === 'quote' && (
                  <>
                    <div className={styles.field}>
                      <span className={styles.fieldLabel}>{t('officeSlideQuoteText')}</span>
                      <textarea
                        className={styles.fieldTextarea}
                        value={currentSlide.quote?.text ?? ''}
                        onChange={(e) =>
                          updateCurrentSlide({
                            quote: {
                              text: e.target.value,
                              author: currentSlide.quote?.author,
                            },
                          })
                        }
                      />
                    </div>
                    <div className={styles.field}>
                      <span className={styles.fieldLabel}>{t('officeSlideQuoteAuthor')}</span>
                      <input
                        type="text"
                        className={styles.fieldInput}
                        value={currentSlide.quote?.author ?? ''}
                        onChange={(e) =>
                          updateCurrentSlide({
                            quote: {
                              text: currentSlide.quote?.text ?? '',
                              author: e.target.value,
                            },
                          })
                        }
                      />
                    </div>
                  </>
                )}

                {currentSlide.layout === 'custom' && (
                  <div className={styles.field}>
                    <span className={styles.fieldLabel}>{t('officeCustomBlocks')}</span>
                    <textarea
                      className={styles.fieldTextarea}
                      value={customJsonDraft}
                      onChange={(e) => {
                        const txt = e.target.value
                        setCustomJsonDraft(txt)
                        try {
                          const parsed = JSON.parse(txt) as unknown
                          if (Array.isArray(parsed)) {
                            updateCurrentSlide({ blocks: parsed as SlideCustomBlock[] })
                          }
                        } catch {
                          // 等待用户补全合法 JSON
                        }
                      }}
                    />
                  </div>
                )}

                <div className={styles.field}>
                  <span className={styles.fieldLabel}>{t('officeSlideNotes')}</span>
                  <textarea
                    className={styles.fieldTextarea}
                    value={currentSlide.notes ?? ''}
                    onChange={(e) => updateCurrentSlide({ notes: e.target.value })}
                  />
                </div>
              </div>
            ) : null}
          </div>

          <div className={styles.bottomPromptBar}>
            <div className={styles.tabs}>
              <button
                type="button"
                className={clsx(styles.tabBtn, pptScope === 'slide' && styles.tabActive)}
                onClick={() => setPptScope('slide')}
              >
                {t('officeScopeCurrentSlide')}
              </button>
              <button
                type="button"
                className={clsx(styles.tabBtn, pptScope === 'deck' && styles.tabActive)}
                onClick={() => setPptScope('deck')}
              >
                {t('officeScopeFullDeck')}
              </button>
            </div>
            {pptScope === 'deck' ? (
              <select
                className={styles.select}
                value={pptSlideCount}
                onChange={(e) => setPptSlideCount(Number(e.target.value))}
                aria-label="slide-count"
              >
                {[6, 10, 15].map((n) => (
                  <option key={n} value={n}>
                    {t('officeSlideCount', { count: n })}
                  </option>
                ))}
              </select>
            ) : null}
            <input
              type="text"
              className={styles.promptInput}
              value={pptInstruction}
              onChange={(e) => setPptInstruction(e.target.value)}
              placeholder={
                pptScope === 'slide'
                  ? t('officeAiEditSlidePlaceholder')
                  : t('officeTopicPlaceholderPpt')
              }
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !generating) {
                  void handlePptPromptSubmit()
                }
              }}
            />
            {canUndoSlide && pptScope === 'slide' ? (
              <button type="button" className={styles.miniBtn} onClick={undoCurrentSlide}>
                {t('officeAiUndo')}
              </button>
            ) : null}
            {generating ? (
              <button
                type="button"
                className={clsx(styles.aiBtn, styles.aiBtnStop)}
                onClick={handleStopAi}
              >
                {t('officeAiStop')}
              </button>
            ) : (
              <button
                type="button"
                className={styles.aiBtn}
                onClick={() => void handlePptPromptSubmit()}
              >
                {pptScope === 'slide' ? t('officeAiEditSlide') : t('officeAiGenerate')}
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          <div className={styles.wordMetaBar}>
            <input
              type="text"
              className={styles.fieldInput}
              value={wordTitle}
              onChange={(e) => useOfficeStudio.setState({ wordTitle: e.target.value })}
              placeholder={t('officeWordTitle')}
            />
            <input
              type="text"
              className={styles.fieldInput}
              value={wordAuthor}
              onChange={(e) => useOfficeStudio.setState({ wordAuthor: e.target.value })}
              placeholder={t('officeWordAuthor')}
            />
            <select
              className={styles.select}
              value={wordTheme}
              onChange={(e) =>
                useOfficeStudio.setState({ wordTheme: e.target.value as WordThemeId })
              }
            >
              {(Object.keys(WORD_THEMES) as WordThemeId[]).map((id) => {
                const cfg = WORD_THEMES[id]
                return (
                  <option key={id} value={id}>
                    {locale === 'zh-CN' ? cfg.nameZh : cfg.nameEn}
                  </option>
                )
              })}
            </select>
            <label className={styles.checkboxLabel}>
              <input
                type="checkbox"
                checked={wordIncludeHeaderFooter}
                onChange={(e) =>
                  useOfficeStudio.setState({ wordIncludeHeaderFooter: e.target.checked })
                }
              />
              <span>{t('officeWordHeaderFooter')}</span>
            </label>
            <div className={styles.tabs}>
              {(['preview', 'edit', 'split'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className={clsx(styles.tabBtn, wordView === mode && styles.tabActive)}
                  onClick={() => setWordView(mode)}
                >
                  {t(
                    mode === 'preview'
                      ? 'officeWordViewPreview'
                      : mode === 'split'
                        ? 'officeWordViewSplit'
                        : 'officeWordViewEdit'
                  )}
                </button>
              ))}
            </div>
          </div>

          <div
            className={clsx(
              styles.bodyArea,
              styles.mainColumn,
              styles.wordBody,
              wordView === 'split' ? styles.wordSplit : styles.wordSingle
            )}
          >
            {wordView !== 'preview' ? (
              <div className={styles.wordEditorPane}>
                <textarea
                  className={styles.wordTextarea}
                  value={wordMarkdown}
                  onChange={(e) => useOfficeStudio.setState({ wordMarkdown: e.target.value })}
                />
              </div>
            ) : null}

            {wordView !== 'edit' ? (
              <div className={styles.wordPreviewPane}>
                <div className={styles.a4Sheet}>
                  <div
                    className={styles.a4Header}
                    style={{ borderBottomColor: `#${activeWordTheme.primaryHex}` }}
                  >
                    <h1
                      className={styles.a4Title}
                      style={{ color: `#${activeWordTheme.primaryHex}` }}
                    >
                      {wordTitle}
                    </h1>
                    {wordSubtitle ? <div className={styles.a4Meta}>{wordSubtitle}</div> : null}
                    <div className={styles.a4Meta}>
                      {[wordAuthor, new Date().toISOString().slice(0, 10)]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </div>
                  <Markdown
                    className="ds-assistant-message-main-content"
                    content={wordMarkdown}
                    loading={generating}
                    cacheKey="office-word-preview"
                    disableLink={false}
                  />
                </div>
              </div>
            ) : null}
          </div>

          <div className={styles.bottomPromptBar}>
            <div className={styles.tabs}>
              <button
                type="button"
                className={clsx(styles.tabBtn, wordScope === 'edit' && styles.tabActive)}
                onClick={() => setWordScope('edit')}
              >
                {t('officeScopeEditWord')}
              </button>
              <button
                type="button"
                className={clsx(styles.tabBtn, wordScope === 'new' && styles.tabActive)}
                onClick={() => setWordScope('new')}
              >
                {t('officeScopeNewWord')}
              </button>
            </div>
            {wordScope === 'new' ? (
              <select
                className={styles.select}
                value={wordDocType}
                onChange={(e) =>
                  useOfficeStudio.setState({ wordDocType: e.target.value as WordDocType })
                }
              >
                <option value="report">{t('officeWordTypeReport')}</option>
                <option value="academic">{t('officeWordTypeAcademic')}</option>
                <option value="minutes">{t('officeWordTypeMinutes')}</option>
                <option value="summary">{t('officeWordTypeSummary')}</option>
              </select>
            ) : null}
            <input
              type="text"
              className={styles.promptInput}
              value={wordInstruction}
              onChange={(e) => setWordInstruction(e.target.value)}
              placeholder={
                wordScope === 'edit'
                  ? t('officeAiEditWordPlaceholder')
                  : t('officeTopicPlaceholderWord')
              }
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !generating) {
                  void handleWordPromptSubmit()
                }
              }}
            />
            {generating ? (
              <button
                type="button"
                className={clsx(styles.aiBtn, styles.aiBtnStop)}
                onClick={handleStopAi}
              >
                {t('officeAiStop')}
              </button>
            ) : (
              <button
                type="button"
                className={styles.aiBtn}
                onClick={() => void handleWordPromptSubmit()}
              >
                {wordScope === 'edit' ? t('officeAiEditSlide') : t('officeAiGenerate')}
              </button>
            )}
          </div>
        </>
      )}
    </aside>
  )

  if (expanded && !isMobile) {
    return createPortal(
      <div
        className={styles.expandedBackdrop}
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) {
            setExpanded(false)
          }
        }}
      >
        {paneNode}
      </div>,
      document.body
    )
  }

  return paneNode
}
