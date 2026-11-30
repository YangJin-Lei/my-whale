import clsx from 'clsx'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslate } from '../../i18n/index.js'
import { exportBlobFile } from '../../services/fileExport.js'
import {
  generateSlideDeckWithAi,
  generateWordDocWithAi,
} from '../../services/office/aiGenerator.js'
import { buildDocxBlob } from '../../services/office/docxGenerator.js'
import { buildPptxBlob } from '../../services/office/pptxGenerator.js'
import {
  SLIDE_THEMES,
  WORD_THEMES,
  type SlideCard,
  type SlideLayout,
  type SlideMetric,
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
  selectSlide,
  setDeckData,
  setDeckTheme,
  setOfficeTab,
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
  const headers = splitRow(lines[0])
  const rows = lines.slice(1).map(splitRow)
  return { headers, rows }
}

export const OfficeStudioModal = () => {
  const t = useTranslate()
  const locale = useSettings((s) => s.locale)
  const open = useOfficeStudio((s) => s.open)
  const activeTab = useOfficeStudio((s) => s.activeTab)
  const referenceSourceText = useOfficeStudio((s) => s.referenceSourceText)
  const deck = useOfficeStudio((s) => s.deck)
  const selectedSlideIndex = useOfficeStudio((s) => s.selectedSlideIndex)
  const wordTitle = useOfficeStudio((s) => s.wordTitle)
  const wordSubtitle = useOfficeStudio((s) => s.wordSubtitle)
  const wordAuthor = useOfficeStudio((s) => s.wordAuthor)
  const wordTheme = useOfficeStudio((s) => s.wordTheme)
  const wordDocType = useOfficeStudio((s) => s.wordDocType)
  const wordMarkdown = useOfficeStudio((s) => s.wordMarkdown)
  const wordIncludeHeaderFooter = useOfficeStudio((s) => s.wordIncludeHeaderFooter)

  const [pptTopic, setPptTopic] = useState('')
  const [pptSlideCount, setPptSlideCount] = useState(10)
  const [wordTopic, setWordTopic] = useState('')
  const [wordView, setWordView] = useState<'preview' | 'edit' | 'split'>('split')
  const [generating, setGenerating] = useState(false)
  const [exporting, setExporting] = useState(false)
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    if (!open) {
      return
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeOfficeStudio()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open])

  useEffect(
    () => () => {
      abortRef.current?.abort()
    },
    []
  )

  if (!open) {
    return null
  }

  const currentSlide = deck.slides[selectedSlideIndex] ?? deck.slides[0]
  const activeWordTheme = WORD_THEMES[wordTheme]

  const handleStopAi = () => {
    abortRef.current?.abort()
    abortRef.current = null
    setGenerating(false)
  }

  const handleGeneratePpt = async () => {
    if (!ensureApiKey()) {
      return
    }
    const topic = pptTopic.trim() || deck.title
    const controller = new AbortController()
    abortRef.current = controller
    setGenerating(true)
    try {
      const nextDeck = await generateSlideDeckWithAi({
        topic,
        slideCount: pptSlideCount,
        theme: deck.theme,
        locale,
        referenceText: pptTopic.trim() ? undefined : referenceSourceText,
        signal: controller.signal,
      })
      setDeckData(nextDeck)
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

  const handleGenerateWord = async () => {
    if (!ensureApiKey()) {
      return
    }
    const topic = wordTopic.trim() || wordTitle
    const controller = new AbortController()
    abortRef.current = controller
    setGenerating(true)
    try {
      const result = await generateWordDocWithAi({
        topic,
        docType: wordDocType,
        locale,
        referenceText: wordTopic.trim() ? undefined : referenceSourceText,
        signal: controller.signal,
        onPartial: (partial) => {
          useOfficeStudio.setState({ wordMarkdown: partial })
        },
      })
      useOfficeStudio.setState({
        wordTitle: result.title,
        wordMarkdown: result.markdown,
      })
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

  return createPortal(
    <div
      className={styles.overlay}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          closeOfficeStudio()
        }
      }}
    >
      <div className={styles.dialog} role="dialog" aria-modal="true" aria-label={t('officeStudio')}>
        <div className={styles.topBar}>
          <div className={styles.brandRow}>
            <div className={styles.brandTitle}>
              <IconSlidesOutline16 />
              <span>{t('officeStudio')}</span>
            </div>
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
            <button
              type="button"
              className={styles.exportBtn}
              disabled={exporting}
              onClick={() => void handleExport()}
            >
              <IconDownloadOutline16 />
              <span>{activeTab === 'ppt' ? t('officeExportPptx') : t('officeExportDocx')}</span>
            </button>
            <IconButton
              tone="primary"
              icon={<IconCloseOutline16 />}
              aria-label={t('close')}
              onClick={closeOfficeStudio}
            />
          </div>
        </div>

        {activeTab === 'ppt' ? (
          <>
            <div className={styles.aiBar}>
              <input
                type="text"
                className={styles.topicInput}
                value={pptTopic}
                onChange={(e) => setPptTopic(e.target.value)}
                placeholder={t('officeTopicPlaceholderPpt')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !generating) {
                    void handleGeneratePpt()
                  }
                }}
              />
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
                  onClick={() => void handleGeneratePpt()}
                >
                  {t('officeAiGenerate')}
                </button>
              )}
            </div>

            <div className={styles.pptWorkspace}>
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
                <button
                  type="button"
                  className={styles.addSlideBtn}
                  onClick={() => addSlideAfterCurrent('bullets')}
                >
                  + {t('officeAddSlide')}
                </button>
              </div>

              <div className={styles.stageCol}>
                <div className={styles.stageToolbar}>
                  <div className={styles.miniBtnRow}>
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
                    <button
                      type="button"
                      className={styles.miniBtn}
                      onClick={duplicateCurrentSlide}
                    >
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

              {currentSlide ? (
                <div className={styles.inspector}>
                  <div className={styles.field}>
                    <span className={styles.fieldLabel}>{t('officeSlideLayout')}</span>
                    <select
                      className={styles.fieldInput}
                      value={currentSlide.layout}
                      onChange={(e) =>
                        updateCurrentSlide({ layout: e.target.value as SlideLayout })
                      }
                    >
                      {LAYOUT_LIST.map((item) => (
                        <option key={item.id} value={item.id}>
                          {t(item.labelKey as Parameters<typeof t>[0])}
                        </option>
                      ))}
                    </select>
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
          </>
        ) : (
          <div className={styles.wordWorkspace}>
            <div className={styles.aiBar}>
              <input
                type="text"
                className={styles.topicInput}
                value={wordTopic}
                onChange={(e) => setWordTopic(e.target.value)}
                placeholder={t('officeTopicPlaceholderWord')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !generating) {
                    void handleGenerateWord()
                  }
                }}
              />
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
                  onClick={() => void handleGenerateWord()}
                >
                  {t('officeAiGenerate')}
                </button>
              )}
            </div>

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
                value={wordSubtitle}
                onChange={(e) => useOfficeStudio.setState({ wordSubtitle: e.target.value })}
                placeholder={t('officeWordSubtitle')}
              />
              <input
                type="text"
                className={styles.fieldInput}
                value={wordAuthor}
                onChange={(e) => useOfficeStudio.setState({ wordAuthor: e.target.value })}
                placeholder={t('officeWordAuthor')}
              />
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
                {(['preview', 'split', 'edit'] as const).map((mode) => (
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
          </div>
        )}
      </div>
    </div>,
    document.body
  )
}
