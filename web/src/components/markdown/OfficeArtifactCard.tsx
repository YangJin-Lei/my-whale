import { memo, useMemo, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { exportBlobFile } from '../../services/fileExport.js'
import { buildDocxBlob, extractDocTitleFromMarkdown } from '../../services/office/docxGenerator.js'
import {
  buildPptxBlob,
  markdownToSlideDeck,
  normalizeSlideDeck,
} from '../../services/office/pptxGenerator.js'
import type { SlideDeck } from '../../services/office/types.js'
import { sanitizeFilename } from '../../services/office/xml.js'
import { IconDocumentOutline16, IconDownloadOutline16, IconSlidesOutline16 } from '../base/icons.js'
import { showToast } from '../base/toastState.js'
import { openDeckInStudio, openWordFromMarkdown } from '../office/officeStudioState.js'
import { SlideCanvas } from '../office/SlideCanvas.js'
import styles from './OfficeArtifactCard.module.css'

const tryParseDeckFromCode = (code: string): SlideDeck => {
  const cleaned = code.trim()
  const first = cleaned.indexOf('{')
  const last = cleaned.lastIndexOf('}')
  if (first !== -1 && last > first) {
    try {
      const parsed = JSON.parse(cleaned.slice(first, last + 1)) as unknown
      if (typeof parsed === 'object' && parsed !== null) {
        return normalizeSlideDeck(parsed, 'AI 演示文稿')
      }
    } catch {
      // 解析失败时自动退回到 Markdown 智能切页
    }
  }
  return markdownToSlideDeck(cleaned || '# AI 演示文稿')
}

export const OfficeArtifactCard = memo(function OfficeArtifactCard({
  kind,
  code,
  loading,
}: {
  kind: 'pptx' | 'word'
  code: string
  loading: boolean
}) {
  const t = useTranslate()
  const [exporting, setExporting] = useState(false)

  const parsedDeck = useMemo(() => {
    if (kind !== 'pptx' || loading) {
      return null
    }
    return tryParseDeckFromCode(code)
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
        const blob = buildPptxBlob(parsedDeck)
        await exportBlobFile(filename, blob)
        showToast({ key: 'officeExportDone', params: { filename } })
      } catch {
        showToast({ key: 'officeExportFailed' })
      } finally {
        setExporting(false)
      }
    }

    return (
      <div className={styles.card} onClick={() => openDeckInStudio(parsedDeck)}>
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
                openDeckInStudio(parsedDeck)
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
