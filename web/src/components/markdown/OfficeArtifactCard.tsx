import { memo, useMemo, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { exportBlobFile } from '../../services/fileExport.js'
import { buildDocxBlob, extractDocTitleFromMarkdown } from '../../services/office/docxGenerator.js'
import { buildPptxBlobAsync } from '../../services/office/pptxGenerator.js'
import { parseDeckFromCodeBlock } from '../../services/office/sessionArtifacts.js'
import { buildXlsxBlob, parseWorkbookFromCodeBlock } from '../../services/office/xlsxGenerator.js'
import { sanitizeFilename } from '../../services/office/xml.js'
import { IconDocumentOutline16, IconDownloadOutline16, IconSlidesOutline16 } from '../base/icons.js'
import { showToast } from '../base/toastState.js'
import {
  openDeckInStudio,
  openWordFromMarkdown,
  openWorkbookInStudio,
} from '../office/officeStudioState.js'
import { SlideCanvas } from '../office/SlideCanvas.js'
import styles from './OfficeArtifactCard.module.css'

export const OfficeArtifactCard = memo(function OfficeArtifactCard({
  kind,
  code,
  loading,
}: {
  kind: 'pptx' | 'word' | 'excel'
  code: string
  loading: boolean
}) {
  const t = useTranslate()
  const [exporting, setExporting] = useState(false)

  const parsedDeck = useMemo(() => {
    if (kind !== 'pptx' || loading) {
      return null
    }
    return parseDeckFromCodeBlock(code)
  }, [kind, code, loading])

  const parsedWorkbook = useMemo(() => {
    if (kind !== 'excel' || loading) {
      return null
    }
    return parseWorkbookFromCodeBlock(code)
  }, [kind, code, loading])

  const wordTitle = useMemo(() => {
    if (kind !== 'word') {
      return ''
    }
    return extractDocTitleFromMarkdown(code, t('officeTabWord'))
  }, [kind, code, t])

  if (loading) {
    if (kind === 'pptx') {
      const slideMatches = code.match(/"layout"\s*:/g)
      const count = slideMatches ? slideMatches.length : 0
      return (
        <div className={styles.loadingBox} role="status">
          <IconSlidesOutline16 />
          <span>{t('officeCardBuildingPpt', { count })}</span>
        </div>
      )
    }
    if (kind === 'excel') {
      const sheetMatches = code.match(/"headers"\s*:/g)
      const count = Math.max(1, sheetMatches ? sheetMatches.length : 0)
      return (
        <div className={styles.loadingBox} role="status">
          <IconDocumentOutline16 />
          <span>{t('officeCardBuildingExcel', { count })}</span>
        </div>
      )
    }
    return (
      <div className={styles.loadingBox} role="status">
        <IconDocumentOutline16 />
        <span>{t('officeCardBuildingWord', { count: code.trim().length })}</span>
      </div>
    )
  }

  if (kind === 'pptx' && parsedDeck) {
    const coverSlide = parsedDeck.slides[0]
    const handleDownloadPptx = async () => {
      if (exporting) {
        return
      }
      setExporting(true)
      try {
        const filename = `${sanitizeFilename(parsedDeck.title, 'presentation')}.pptx`
        const blob = await buildPptxBlobAsync(parsedDeck)
        await exportBlobFile(filename, blob)
        showToast({ key: 'officeExportDone', params: { filename } })
      } catch {
        showToast({ key: 'officeExportFailed' })
      } finally {
        setExporting(false)
      }
    }

    return (
      <div className={styles.card} onClick={() => openDeckInStudio(parsedDeck, code)}>
        {coverSlide ? (
          <div className={styles.thumbWrap}>
            <SlideCanvas
              slide={coverSlide}
              deck={parsedDeck}
              index={0}
              total={parsedDeck.slides.length}
              compact
            />
          </div>
        ) : null}
        <div className={styles.meta}>
          <div className={styles.badgeRow}>
            <span className={styles.extPill}>.PPTX</span>
            <span className={styles.subInfo}>
              {t('officeSlideCount', { count: parsedDeck.slides.length })}
            </span>
          </div>
          <div className={styles.title} title={parsedDeck.title}>
            {parsedDeck.title}
          </div>
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.primaryBtn}
              disabled={exporting}
              onClick={(event) => {
                event.stopPropagation()
                void handleDownloadPptx()
              }}
            >
              <IconDownloadOutline16 />
              <span>{t('officeDownloadPptx')}</span>
            </button>
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={(event) => {
                event.stopPropagation()
                openDeckInStudio(parsedDeck, code)
              }}
            >
              <IconSlidesOutline16 />
              <span>{t('officeEditInStudio')}</span>
            </button>
          </div>
        </div>
      </div>
    )
  }

  if (kind === 'excel' && parsedWorkbook) {
    const firstSheet = parsedWorkbook.sheets[0]
    const handleDownloadXlsx = async () => {
      if (exporting) {
        return
      }
      setExporting(true)
      try {
        const filename = `${sanitizeFilename(parsedWorkbook.title, 'spreadsheet')}.xlsx`
        const blob = buildXlsxBlob(parsedWorkbook)
        await exportBlobFile(filename, blob)
        showToast({ key: 'officeExportDone', params: { filename } })
      } catch {
        showToast({ key: 'officeExportFailed' })
      } finally {
        setExporting(false)
      }
    }

    return (
      <div className={styles.card} onClick={() => openWorkbookInStudio(parsedWorkbook, code)}>
        <div
          className={styles.wordBadge}
          style={{ background: 'rgba(16, 185, 129, 0.12)', color: '#047857' }}
        >
          <IconDocumentOutline16 />
          <span>XLSX</span>
        </div>
        <div className={styles.meta}>
          <div className={styles.badgeRow}>
            <span className={styles.extPill}>.XLSX</span>
            <span className={styles.subInfo}>
              {t('officeExcelSummary', {
                sheets: parsedWorkbook.sheets.length,
                rows: firstSheet?.rows.length ?? 0,
              })}
            </span>
          </div>
          <div className={styles.title} title={parsedWorkbook.title}>
            {parsedWorkbook.title}
          </div>
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.primaryBtn}
              disabled={exporting}
              onClick={(event) => {
                event.stopPropagation()
                void handleDownloadXlsx()
              }}
            >
              <IconDownloadOutline16 />
              <span>{t('officeDownloadXlsx')}</span>
            </button>
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={(event) => {
                event.stopPropagation()
                openWorkbookInStudio(parsedWorkbook, code)
              }}
            >
              <IconDocumentOutline16 />
              <span>{t('officeEditInStudio')}</span>
            </button>
          </div>
        </div>
      </div>
    )
  }

  const handleDownloadWord = async () => {
    if (exporting) {
      return
    }
    setExporting(true)
    try {
      const title = wordTitle || t('officeTabWord')
      const filename = `${sanitizeFilename(title, 'document')}.docx`
      const blob = buildDocxBlob(code, { title })
      await exportBlobFile(filename, blob)
      showToast({ key: 'officeExportDone', params: { filename } })
    } catch {
      showToast({ key: 'officeExportFailed' })
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className={styles.card} onClick={() => openWordFromMarkdown(code, wordTitle)}>
      <div className={styles.wordBadge}>
        <IconDocumentOutline16 />
        <span>DOCX</span>
      </div>
      <div className={styles.meta}>
        <div className={styles.badgeRow}>
          <span className={styles.extPill}>.DOCX</span>
          <span className={styles.subInfo}>{code.trim().length} chars</span>
        </div>
        <div className={styles.title} title={wordTitle}>
          {wordTitle}
        </div>
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.primaryBtn}
            disabled={exporting}
            onClick={(event) => {
              event.stopPropagation()
              void handleDownloadWord()
            }}
          >
            <IconDownloadOutline16 />
            <span>{t('officeDownloadDocx')}</span>
          </button>
          <button
            type="button"
            className={styles.secondaryBtn}
            onClick={(event) => {
              event.stopPropagation()
              openWordFromMarkdown(code, wordTitle)
            }}
          >
            <IconDocumentOutline16 />
            <span>{t('officeEditInStudio')}</span>
          </button>
        </div>
      </div>
    </div>
  )
})
