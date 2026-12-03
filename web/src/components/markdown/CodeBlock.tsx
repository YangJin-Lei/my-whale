import { useTranslate } from '../../i18n/index.js'
import { memo, useEffect, useMemo, useReducer, useState } from 'react'
import Prism from 'prismjs'
import {
  getHighlightLang,
  isHighlightLoaded,
  loadHighlight,
} from '../../services/markdown/highlight.js'
import { IconCheckOutline16, IconCopyOutline16 } from '../base/icons.js'
import { showToast } from '../base/toastState.js'
import { copyText } from '../../utils/clipboard.js'
import { MermaidDiagram } from './MermaidDiagram.js'
import { OfficeArtifactCard } from './OfficeArtifactCard.js'
import styles from './CodeBlock.module.css'

/** 代码块标题栏：左侧语言名，右侧复制 */
const CodeInfoRow = ({
  code,
  infostring,
  showRichView,
  cardLabel,
  onToggleRichView,
}: {
  code: string
  infostring: string
  showRichView: boolean
  cardLabel?: string
  onToggleRichView?: () => void
}) => {
  const t = useTranslate()
  const [copied, setCopied] = useState(false)
  return (
    <div className={styles.container}>
      {onToggleRichView ? (
        <div className="md-code-block-switch" aria-label={t('mermaidSwitchLabel')}>
          <button
            type="button"
            className={styles.button}
            aria-pressed={showRichView}
            onClick={() => !showRichView && onToggleRichView()}
          >
            {cardLabel ?? t('mermaidDiagram')}
          </button>
          <button
            type="button"
            className={styles.button}
            aria-pressed={!showRichView}
            onClick={() => showRichView && onToggleRichView()}
          >
            {t('mermaidCode')}
          </button>
        </div>
      ) : (
        <span className={styles.name}>{infostring}</span>
      )}
      <button
        type="button"
        className={styles.button}
        onClick={async () => {
          if (!(await copyText(code))) {
            showToast({ key: 'copyFailed' })
            return
          }
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        }}
      >
        {copied ? <IconCheckOutline16 /> : <IconCopyOutline16 />}
        <span>{t(copied ? 'copied' : 'copy')}</span>
      </button>
    </div>
  )
}

/** 代码块：语言包按需加载，不支持或尚未加载的语言按纯文本显示 */
export const CodeBlock = memo(function CodeBlock({
  code,
  infostring,
  loading = false,
}: {
  code: string
  infostring: string
  loading?: boolean
}) {
  const t = useTranslate()
  const langLower = infostring.toLowerCase()
  const isMermaid = langLower === 'mermaid'
  const officeKind: 'pptx' | 'word' | 'excel' | null =
    langLower === 'pptx-deck'
      ? 'pptx'
      : langLower === 'word-doc'
        ? 'word'
        : langLower === 'excel-book'
          ? 'excel'
          : null
  const hasRichView = isMermaid || officeKind !== null
  const [showRichView, setShowRichView] = useState(true)
  // 语言包注册在全局 Prism 上，每次渲染直接判断；加载完成后触发一次重渲染
  const rerender = useReducer((n: number) => n + 1, 0)[1]
  const effectiveInfo =
    officeKind === 'pptx' || officeKind === 'excel'
      ? 'json'
      : officeKind === 'word'
        ? 'markdown'
        : infostring
  const lang = getHighlightLang(effectiveInfo)
  const loaded = lang !== null && isHighlightLoaded(lang)
  useEffect(() => {
    if (lang === null || loaded) {
      return
    }
    let unmounted = false
    loadHighlight(lang).then(() => {
      if (!unmounted) {
        rerender()
      }
    })
    return () => {
      unmounted = true
    }
  }, [lang, loaded, rerender])
  const renderedHtml = useMemo(() => {
    const name = lang !== null && loaded ? lang : 'plaintext'
    return Prism.highlight(code, Prism.languages[name], name)
  }, [code, lang, loaded])
  return (
    <div className="md-code-block">
      <div className="md-code-block-banner">
        <CodeInfoRow
          code={code}
          infostring={infostring}
          showRichView={showRichView}
          cardLabel={officeKind !== null ? t('officeCardPreview') : undefined}
          onToggleRichView={hasRichView ? () => setShowRichView((show) => !show) : undefined}
        />
      </div>
      {isMermaid && showRichView ? (
        <MermaidDiagram code={code} loading={loading} />
      ) : officeKind !== null && showRichView ? (
        <OfficeArtifactCard kind={officeKind} code={code} loading={loading} />
      ) : (
        <pre dangerouslySetInnerHTML={{ __html: renderedHtml }}></pre>
      )}
    </div>
  )
})
