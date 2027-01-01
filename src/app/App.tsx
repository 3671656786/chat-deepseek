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
import { useCloudSyncState } from '../services/chat/cloudSyncState.js'
import { Button } from '../components/base/Button.js'
import { setDraftText } from '../services/chat/drafts.js'
import { sendMessage } from '../services/chat/store.js'
import { stopReadAloud } from '../services/speech/readAloud.js'
import { CollapsedSider } from '../components/sider/CollapsedSider.js'
import { closeMobileSider } from '../components/sider/mobileSiderState.js'
import { MobileSider, Sider } from '../components/sider/Sider.js'
import styles from './App.module.css'

const SHARE_ROUTE = /^\/(?:share|s)\/([A-Za-z0-9_-]+)\/?$/

/** /share/<id> 走官方风格的只读分享页，不初始化聊天与 API Key 弹窗 */
export const App = () => {
  const shareId = SHARE_ROUTE.exec(window.location.pathname)?.[1]
  return shareId ? <ShareView shareId={shareId} /> : <MainApp />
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
  const cloudSync = useSettings((state) => state.cloudSync)
  const syncingCloud = useCloudSyncState((state) => state.syncing)
  useEffect(() => {
    if (!accountToken || !cloudSync) {
      return
    }
    return bindCloudSync()
  }, [accountToken, cloudSync])

  // 云端/分享接口返回 401 时提示重新登录
  useEffect(() => {
    const onExpired = () => showToast({ key: 'authExpired', type: 'error' })
    window.addEventListener(AUTH_EXPIRED_EVENT, onExpired)
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, onExpired)
  }, [])

  // 搜索结果面板只属于当前会话
  useEffect(closeSearchPanel, [activeId])
  // 切换会话时停止朗读
  useEffect(stopReadAloud, [activeId])
  // 移动端选中会话、切换布局后收起抽屉
  useEffect(closeMobileSider, [activeId, isMobile])

  useEffect(() => {
    void initChat()
    // 首次打开先在设置里输入 API Key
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
    <>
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
      </div>
      {syncingCloud ? (
        <div className={styles.cloudSyncBanner} role="status">
          <span className={styles.cloudSyncSpinner} />
          {t('cloudSyncInProgress')}
        </div>
      ) : null}
      <SettingsDialog />
      <ConversationSearch />
      <Toast />
    </>
  )
}
