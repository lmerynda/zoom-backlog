/** The agent's chats. One chat per job and thing of a server: asking again opens the same one. */
import { useAppApi, useChatLauncher, useHostSessions } from '@kirocrew/app-sdk'
import { useState } from 'react'
import { addressOf } from './address'
import { type Failure, failureOf } from './data'
import { clean } from './mask'

const AGENT = 'zoom-backlog-groomer'
const PREFIX = 'zoom-backlog-'
/** The tab beside the chat (`contributes.panelTabs[].id` in app.json), which shows what the chat is about. */
export const PANEL = 'about'

/** `about`: the thing, as its address names it; `server`: the id of the server it is on, by which the agent's command knows it. */
export interface Chat { key: string; title: string; request: string; about: Record<string, string>; server: string }
/** `waiting`: the agent stands still until the person answers it. */
export type ChatState = 'running' | 'waiting' | null

/** What the dashboard's own list says of a chat, as far as this page needs it. */
interface Slot { key: string; running: boolean; pending_approval_info?: object | null; needs_full_chat?: boolean }

/**
 * Whether the chat may hold text that was not sent: the request, as it was or as the person changed it, or their own.
 * The dashboard keeps it in this browser under this name and has no way for an app to ask. What cannot be read there
 * may be such a text.
 */
function mayHoldText(slotKey: string): boolean {
  try {
    const drafts = JSON.parse(localStorage.getItem('mc-chat-drafts') ?? '{}') as Record<string, string | { text: string }>
    const draft = drafts[slotKey] ?? ''
    return (typeof draft === 'string' ? draft : draft.text).trim() !== ''
  } catch {
    return true
  }
}

export function useAgentChat() {
  const api = useAppApi()
  const { createChat, openChat } = useChatLauncher()
  const { sessions } = useHostSessions()
  const [failed, setFailed] = useState<(Failure & { retry: () => void }) | null>(null)
  const stateOf = (key: string): ChatState => {
    const chat = sessions?.find((session) => session.key === PREFIX + key)
    if (!chat) return null
    // Not `waitingForInput`: that is true of every chat in which the agent spoke last, a finished one too.
    if (chat.pendingApproval || chat.needsFullChat) return 'waiting'
    return chat.running ? 'running' : null
  }
  /** Opens the chat with the request as a draft. A chat already at work, or with text not sent yet, is just shown. */
  const open = async (chat: Chat) => {
    const { key, title, request, about, server } = chat
    setFailed(null)
    try {
      const slotKey = PREFIX + key
      // Asked now: the list in `sessions` is also empty while it loads. Only a new chat gets the title, because it
      // would rename one that is there, and the person may have given that one a name.
      const there = (await api.get<Slot[]>('/api/chat/slots')).find((one) => one.key === slotKey)
      if (!there) await createChat({ slotKey, agent: AGENT, title })
      const atWork = there && (there.running || there.pending_approval_info || there.needs_full_chat)
      if (atWork || mayHoldText(slotKey)) return openChat({ slotKey, panelTab: PANEL })
      openChat({ slotKey, panelTab: PANEL, message: `${request}\n\n${window.location.origin}${addressOf('zoom-backlog', { ...about, server })}`, autoSend: false })
    } catch (reason) {
      setFailed({ ...failureOf(reason), retry: () => void open(chat) })
    }
  }
  /** `failed`: why the last one did not open. */
  return { stateOf, open, failed }
}
export type AgentChat = ReturnType<typeof useAgentChat>

/** What a chat is about: an item of a product, a product, or the whole backlog. */
export interface Thing { product?: string; item?: string }
/** The thing with the id of its server: what has the same name on another one is something else. */
export interface Subject { server: string; thing: Thing }

/** The subject of one of this app's own chats, read from its key; null for a key of another kind. */
export function subjectOf(slotKey: string): Subject | null {
  const [, server, job, product, home, item] = /^([0-9a-f]{8})-(?:(everything)|groom-(.+)|item-([^.]+)\.(.+))$/.exec(slotKey.slice(PREFIX.length)) ?? []
  if (!server) return null
  return { server, thing: job ? {} : product ? { product } : { product: home, item } }
}

/**
 * The end of the id of every grooming pass that the agent of this chat makes: its command gives the agent such an id
 * (`chat_mark` in backlog.py, the same sum), and the tab beside the chat knows the pass by it. '' for a chat without a name.
 */
export function markOf(sessionKey: string): string {
  if (!sessionKey) return ''
  let sum = 0x811c9dc5 // FNV-1a
  for (const byte of new TextEncoder().encode(sessionKey)) sum = Math.imul(sum ^ byte, 0x01000193) >>> 0
  return `-c${sum.toString(16).padStart(8, '0')}`
}

export const groomKey = (server: string, product: string) => `${server}-groom-${product}`

/**
 * A request is what a person would write, and the address of the thing it is about. The agent gets everything else
 * from that address with the command of its skill (skills/zoom-backlog/scripts/backlog.py). What somebody else called
 * a thing is masked before it stands in the sentence, and in the chat's name.
 */
export const groomChat = (server: string, product: { id: string; name: string }): Chat => ({
  key: groomKey(server, product.id),
  title: `Groom ${clean(product.name)}`,
  request: `Groom ${clean(product.name)}`,
  about: { product: product.id },
  server,
})

export const productsChat = (server: string): Chat => ({
  key: `${server}-everything`,
  title: 'Ask about the backlog',
  request: 'Which products need grooming, and what is planned for this week?',
  about: {},
  server,
})

export const itemChat = (server: string, product: { id: string; name: string }, item: { id: string; title: string }): Chat => ({
  key: `${server}-item-${product.id}.${item.id}`, // two products may have an item of the same id; no id has a dot
  title: clean(item.title),
  request: `Where does “${clean(item.title)}” in ${clean(product.name)} stand, and what holds it up?`,
  about: { product: product.id, item: item.id },
  server,
})
