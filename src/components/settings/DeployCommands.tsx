import { useState } from 'react'
import { useTranslate, type TranslationKey } from '../../i18n/index.js'
import { copyText } from '../../utils/clipboard.js'
import { IconCheckOutline16, IconCopyOutline16 } from '../base/icons.js'
import styles from './Settings.module.css'

const REPO_RAW = 'https://raw.githubusercontent.com/3671656786/chat-deepseek/main'

const COMMANDS: {
  id: string
  label: TranslationKey
  hint: TranslationKey
  code: string
}[] = [
  {
    id: 'linux',
    label: 'deployCmdLinux',
    hint: 'deployCmdLinuxHint',
    code: `curl -fsSL ${REPO_RAW}/auto.sh | bash`,
  },
  {
    id: 'windows',
    label: 'deployCmdWindows',
    hint: 'deployCmdWindowsHint',
    code: `Invoke-WebRequest -Uri "${REPO_RAW}/auto.bat" -OutFile auto.bat; .\\auto.bat`,
  },
  {
    id: 'pm2',
    label: 'deployCmdPm2',
    hint: 'deployCmdPm2Hint',
    code: `curl -fsSL ${REPO_RAW}/pm2-register.sh | bash`,
  },
]

export const DeployCommands = () => {
  const t = useTranslate()
  const [copiedId, setCopiedId] = useState<string | null>(null)

  const copy = async (id: string, code: string) => {
    if (!(await copyText(code))) {
      return
    }
    setCopiedId(id)
    setTimeout(() => setCopiedId((current) => (current === id ? null : current)), 1500)
  }

  return (
    <div className={styles.providerPanel}>
      <div className={styles.fieldHint}>{t('deployCmdIntro')}</div>
      {COMMANDS.map((item) => (
        <div key={item.id} className={styles.field}>
          <div className={styles.fieldLabel}>{t(item.label)}</div>
          <div className={styles.commandRow}>
            <code className={styles.commandCode}>{item.code}</code>
            <button
              type="button"
              className={styles.commandCopy}
              aria-label={t('copy')}
              title={t('copy')}
              onClick={() => void copy(item.id, item.code)}
            >
              {copiedId === item.id ? <IconCheckOutline16 /> : <IconCopyOutline16 />}
            </button>
          </div>
          <div className={styles.fieldHint}>{t(item.hint)}</div>
        </div>
      ))}
      <div className={styles.fieldHint}>{t('deployCmdSafety')}</div>
    </div>
  )
}
