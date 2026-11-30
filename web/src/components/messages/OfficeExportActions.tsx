import { useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { exportBlobFile } from '../../services/fileExport.js'
import { buildDocxBlob, extractDocTitleFromMarkdown } from '../../services/office/docxGenerator.js'
import { sanitizeFilename } from '../../services/office/xml.js'
import { IconDocumentOutline16, IconSlidesOutline16 } from '../base/icons.js'
import { IconButton } from '../base/IconButton.js'
import { showToast } from '../base/toastState.js'
import { openPptFromMarkdown } from '../office/officeStudioState.js'

export const OfficeExportActions = ({ markdown }: { markdown: string }) => {
  const t = useTranslate()
  const [busyWord, setBusyWord] = useState(false)

  const handleExportWord = async () => {
    if (busyWord) {
      return
    }
    setBusyWord(true)
    try {
      const title = extractDocTitleFromMarkdown(markdown)
      const filename = `${sanitizeFilename(title, 'document')}.docx`
      const blob = buildDocxBlob(markdown, { title })
      await exportBlobFile(filename, blob)
      showToast({ key: 'officeExportDone', params: { filename } })
    } catch {
      showToast({ key: 'officeExportFailed' })
    } finally {
      setBusyWord(false)
    }
  }

  return (
    <>
      <IconButton
        icon={<IconDocumentOutline16 />}
        tooltip={t('officeExportWord')}
        tooltipPlacement="bottom"
        disabled={busyWord}
        onClick={() => void handleExportWord()}
      />
      <IconButton
        icon={<IconSlidesOutline16 />}
        tooltip={t('officeToPpt')}
        tooltipPlacement="bottom"
        onClick={() => openPptFromMarkdown(markdown)}
      />
    </>
  )
}
