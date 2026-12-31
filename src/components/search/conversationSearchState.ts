import { create } from 'zustand'

type Anchor = { top: number; left: number }

type ConversationSearchState = {
  open: boolean
  anchor: Anchor | null
  openSearch: (anchor?: Anchor | null) => void
  closeSearch: () => void
}

/** 左上角「搜索历史对话」浮层的开关与锚点 */
export const useConversationSearch = create<ConversationSearchState>((set) => ({
  open: false,
  anchor: null,
  openSearch: (anchor = null) => set({ open: true, anchor }),
  closeSearch: () => set({ open: false, anchor: null }),
}))

export const openSearch = (anchor?: Anchor | null) => useConversationSearch.getState().openSearch(anchor)

