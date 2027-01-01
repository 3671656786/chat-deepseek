import { useEffect } from 'react'
import { useTranslate } from '../i18n/index.js'
import { useSettings } from '../services/settings.js'
import { useIsMobile, useMobileViewport, usePreventPageScroll } from './viewport.js'
import {
  bindChatPersistence,
  initChat,
  retrySaveSessions,
  selectSession,
  useChatStore,
} from '../services/chat/store.js'
import { SearchPanel } from '../components/search/SearchPanel.js'
import { closeSearchPanel } from '../components/search/searchPanelState.js'
import { SessionView } from '../components/session/SessionView.js'
import { MobileHeader } from '../components/session/MobileHeader.js'
import { Welcome } from '../components/session/Welcome.js'
import { ensureApiKey } from '../components/settings/settingsDialogState.js'
import { SettingsDialog } from '../components/settings/SettingsDialog.js'
import { ConversationSearch } from '../components/search/ConversationSearch.js'
import { ShareView } from '../components/share/ShareView.js'
import { Toast } from '../components/base/Toast.js'
import { showToast } from '../components/base/toastState.js'
import { onUploadNotice } from '../services/attachments.js'
import { AUTH_EXPIRED_EVENT } from '../services/account.js'
import { bindCloudSync } from '../services/chat/cloudSyncScheduler.js'
import { Button } from '../components/base/Button.js'
import { setDraftText } from '../services/chat/drafts.js'
import { sendMessage } from '../services/chat/store.js'
import { stopReadAloud } from '../services/speech/readAloud.js'
import { CollapsedSider } from '../components/sider/CollapsedSider.js'
import { closeMobileSider } from '../components/sider/mobileSiderState.js'
import { MobileSider, Sider } from '../components/sider/Sider.js'
import {
  bootstrapAccount,
  useAccountSession,
} from '../services/accountSession.js'
import {
  AccountErrorView,
  LoginView,
  SplashScreen,
} from '../components/account/LoginView.js'
import { SyncProgressPanel } from '../components/account/SyncProgressPanel.js'
import styles from './App.module.css'

const SHARE_ROUTE = /^\/(?:share|s)\/([A-Za-z0-9_-]+)\/?$/

/** /share/<id> 走官方风格的只读分享页；其余页面必须先登录 */
export const App = () => {
  const shareId = SHARE_ROUTE.exec(window.location.pathname)?.[1]
  return shareId ? <ShareView shareId={shareId} /> : <Root />
}

const Root = () => {
  const t = useTranslate()
  const phase = useAccountSession((state) => state.phase)
  const error = useAccountSession((state) => state.error)

  useEffect(() => {
    void bootstrapAccount()
  }, [])

  // 登录失效提示（登录页与主界面都能看到）
  useEffect(() => {
    const onExpired = () => showToast({ key: 'authExpired', type: 'error' })
    window.addEventListener(AUTH_EXPIRED_EVENT, onExpired)
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, onExpired)
  }, [])

  let content
  if (phase === 'checking') {
    content = <SplashScreen label={t('splashChecking')} />
  } else if (phase === 'activating') {
    content = <SplashScreen label={t('splashRestoring')} />
  } else if (phase === 'error') {
    content = (
      <AccountErrorView
        message={error || t('sessionLoadFailed')}
        onRetry={() => void bootstrapAccount(true)}
      />
    )
  } else if (phase === 'guest') {
    content = <LoginView />
  } else {
    content = <MainApp />
  }

  return (
    <>
      {content}
      <SyncProgressPanel />
      <Toast />
    </>
  )
}

const MainApp = () => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const locale = useSettings((state) => state.locale)
  // 移动端侧边栏以独立抽屉管理开合状态
  const siderCollapsed = useSettings((state) => state.siderCollapsed) && !isMobile
  const ready = useChatStore((state) => state.ready)
  const initError = useChatStore((state) => state.initError)
  const saveError = useChatStore((state) => Object.values(state.sessionSaveErrors).some(Boolean))
  const importingHistory = useChatStore((state) => state.importingHistory)
  const session = useChatStore((state) =>
    state.activeId !== null && Object.hasOwn(state.sessionCache, state.activeId)
      ? state.sessionCache[state.activeId]
      : undefined
  )
  const sessionLoadError = useChatStore((state) =>
    state.activeId === null ? false : state.sessionLoadErrors[state.activeId] === true
  )
  const frameRef = useMobileViewport(isMobile)
  const streaming = useChatStore((state) =>
    state.activeId === null ? false : Object.hasOwn(state.streaming, state.activeId)
  )
  const activeId = useChatStore((state) => state.activeId)

  usePreventPageScroll(isMobile)

  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])

  // 文件数、存储空间达到上限时，附件上只显示「上传失败」，原因用 toast 说明
  useEffect(() => onUploadNotice(showToast), [])
  useEffect(bindChatPersistence, [])

  const accountToken = useSettings((state) => state.accountToken)
  // 云端保存始终开启：登录后立即绑定定时增量拉取
  useEffect(() => {
    if (!accountToken) {
      return
    }
    return bindCloudSync()
  }, [accountToken])

  // 搜索结果面板只属于当前会话
  useEffect(closeSearchPanel, [activeId])
  // 切换会话时停止朗读
  useEffect(stopReadAloud, [activeId])
  // 移动端选中会话、切换布局后收起抽屉
  useEffect(closeMobileSider, [activeId, isMobile])

  useEffect(() => {
    // 首次使用尚未配置 API Key 时打开设置
    ensureApiKey()

    // 从分享页导入会话并继续对话
    const params = new URLSearchParams(window.location.search)
    const importId = params.get('import')
    if (!importId) {
      return
    }
    const prompt = params.get('prompt') || ''
    window.history.replaceState(null, '', '/')
    void initChat().then(() => {
      selectSession(importId)
      if (prompt) {
        setDraftText(importId, prompt)
        if (useSettings.getState().apiKey) {
          setTimeout(() => sendMessage(importId), 80)
        }
      }
    })
  }, [])

  return (
    <div ref={frameRef} className={styles.frame}>
      {isMobile ? <MobileSider /> : siderCollapsed ? null : <Sider />}
      <main className={styles.main}>
        {saveError ? (
          <div className={styles.saveError} role="alert">
            <span>{t('sessionSaveFailed')}</span>
            <Button
              variant="outlined"
              size="s"
              disabled={importingHistory}
              onClick={retrySaveSessions}
            >
              {t('retry')}
            </Button>
          </div>
        ) : null}
        <div className={styles.content}>
          {siderCollapsed ? <CollapsedSider /> : null}
          {!ready || (activeId !== null && !session) ? (
            <div className={styles.loadingView}>
              {isMobile ? <MobileHeader /> : null}
              <div className={styles.loadingState} role="status" aria-live="polite">
                <span>
                  {(!ready ? initError : sessionLoadError)
                    ? t(!ready ? 'sessionListLoadFailed' : 'sessionLoadFailed')
                    : t('sessionLoading')}
                </span>
                {(!ready ? initError : sessionLoadError) ? (
                  <Button
                    variant="outlined"
                    size="m"
                    onClick={() => {
                      if (!ready) {
                        void initChat()
                      } else if (activeId !== null) {
                        selectSession(activeId)
                      }
                    }}
                  >
                    {t('retry')}
                  </Button>
                ) : null}
              </div>
            </div>
          ) : session ? (
            <SessionView
              session={session}
              streaming={streaming}
              siderCollapsed={siderCollapsed}
            />
          ) : (
            <Welcome />
          )}
        </div>
      </main>
      <SearchPanel />
      <SettingsDialog />
      <ConversationSearch />
    </div>
  )
}
