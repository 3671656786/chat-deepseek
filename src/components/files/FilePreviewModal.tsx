import { useEffect, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { getExtension } from '../../services/attachments.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import styles from './FilePreviewModal.module.css'

const TEXT_EXTS = new Set([
  'TXT', 'MD', 'MARKDOWN', 'JSON', 'CSV', 'LOG', 'XML', 'YAML', 'YML', 'INI', 'CONF',
  'JS', 'JSX', 'TS', 'TSX', 'PY', 'JAVA', 'C', 'CPP', 'H', 'Hpp'.toUpperCase(), 'CS', 'GO', 'RS', 'PHP', 'RUBY',
  'HTML', 'CSS', 'SCSS', 'LESS', 'SQL', 'SH', 'BAT', 'PS1', 'ENV',
])

const isText = (name: string, type: string) =>
  type.startsWith('text/') || TEXT_EXTS.has(getExtension(name))

/** 仿官方附件预览：文本/PDF/图片在弹窗内直接查看，并提供下载与新标签打开 */
export const FilePreviewModal = ({
  name,
  url,
  type,
  onClose,
}: {
  name: string
  url: string
  type: string
  onClose: () => void
}) => {
  const t = useTranslate()
  const [text, setText] = useState<string | null>(null)
  const [truncated, setTruncated] = useState(false)
  const image = type.startsWith('image/')
  const pdf = type === 'application/pdf'
  const textMode = !image && !pdf && isText(name, type)

  useEffect(() => {
    if (!textMode) {
      return
    }
    let active = true
    fetch(url)
      .then((r) => r.text())
      .then((content) => {
        if (!active) {
          return
        }
        setTruncated(content.length > 200_000)
        setText(content.slice(0, 200_000))
      })
      .catch(() => {
        if (active) {
          setText('')
        }
      })
    return () => {
      active = false
    }
  }, [url, textMode])

  return (
    <Modal
      title={<span className={styles.title}>{name}</span>}
      closable
      className={styles.modal}
      onClose={onClose}
      footer={
        <>
          <Button
            variant="outlined"
            size="m"
            onClick={() => window.open(url, '_blank', 'noopener,noreferrer')}
          >
            {t('fileOpenInTab')}
          </Button>
          <a className={styles.download} href={url} download={name}>
            {t('fileDownload')}
          </a>
        </>
      }
    >
      <div className={styles.body}>
        {image ? (
          <img className={styles.image} src={url} alt={name} />
        ) : pdf ? (
          <iframe className={styles.pdf} src={url} title={name} />
        ) : textMode ? (
          text === null ? (
            <div className={styles.state}>{t('sessionLoading')}</div>
          ) : (
            <div className={styles.textWrap}>
              <pre className={styles.text}>{text}</pre>
              {truncated ? <div className={styles.state}>{t('filePreviewTruncated')}</div> : null}
            </div>
          )
        ) : (
          <div className={styles.state}>{t('filePreviewUnsupported')}</div>
        )}
      </div>
    </Modal>
  )
}
