/** The agent's chats. One chat per job and thing: asking again opens the same one. */
import { useChatLauncher, useHostSessions, useNotify } from '@kirocrew/app-sdk'
import { errorText } from './data'

const AGENT = 'zoom-backlog-groomer'
const PREFIX = 'zoom-backlog-'

export interface Chat { key: string; title: string; message: string }
/** `waiting`: the agent stands still until the person answers it. */
export type ChatState = 'running' | 'waiting' | null

/**
 * Whether the chat holds text that was not sent: the request, as it was or as the person changed it, or their own.
 * The dashboard keeps it in this browser under this name and has no way for an app to ask.
 */
function hasUnsent(slotKey: string): boolean {
  const drafts = JSON.parse(localStorage.getItem('mc-chat-drafts') ?? '{}') as Record<string, string | { text: string }>
  const draft = drafts[slotKey] ?? ''
  return (typeof draft === 'string' ? draft : draft.text).trim() !== ''
}

export function useAgentChat() {
  const { createChat, openChat } = useChatLauncher()
  const { sessions } = useHostSessions()
  const notify = useNotify()
  const stateOf = (key: string): ChatState => {
    const chat = sessions?.find((session) => session.key === PREFIX + key)
    if (!chat) return null
    // Not `waitingForInput`: that is true of every chat in which the agent spoke last, a finished one too.
    if (chat.pendingApproval || chat.needsFullChat) return 'waiting'
    return chat.running ? 'running' : null
  }
  /** Opens the chat with the request as a draft. A chat already at work, or with text not sent yet, is just shown. */
  const open = async ({ key, title, message }: Chat) => {
    try {
      const slotKey = await createChat({ slotKey: PREFIX + key, agent: AGENT, title })
      openChat(stateOf(key) || hasUnsent(slotKey) ? { slotKey } : { slotKey, message, autoSend: false })
    } catch (reason) {
      notify(`The chat did not open. ${errorText(reason)}`, { type: 'error' })
    }
  }
  return { stateOf, open }
}

/**
 * What every request tells the agent, so that it needs to look up nothing, and ask for nothing, before it starts.
 * `$zoom-backlog` in a request makes the dashboard send the skill's text along.
 */
const facts = (server: string, place: string) =>
  `Server: ${server}\nEnd with this link: ${window.location.origin}${place}`

export const groomKey = (product: string) => `groom-${product}`

export function groomChat(server: string, product: { id: string; name: string }, fresh: string[], weekEnded: boolean): Chat {
  const asks = [
    `Groom ${product.name} with the $zoom-backlog skill (product id ${product.id}).`,
    ...(fresh.length ? [`New material: ${fresh.join('; ')}.`] : []),
    ...(weekEnded ? ['The week plan has ended: plan the next seven days.'] : []),
  ]
  return {
    key: groomKey(product.id),
    title: `Groom ${product.name}`,
    message: `${asks.join(' ')}\n\n${facts(server, `/apps/zoom-backlog?product=${product.id}&tab=changes`)}`,
  }
}

export const productsChat = (server: string): Chat => ({
  key: 'ask-products',
  title: 'Ask about the backlog',
  message: `Which products need grooming, and what is planned for this week? Use the $zoom-backlog skill.\n\n${facts(server, '/apps/zoom-backlog')}`,
})

export const itemChat = (server: string, product: { id: string; name: string }, item: { id: string; title: string }): Chat => ({
  key: `item-${product.id}.${item.id}`, // two products may have an item of the same id; no id has a dot
  title: item.title,
  message: `About "${item.title}" in ${product.name} (item ${item.id}, product id ${product.id}, $zoom-backlog skill): \n\n${facts(server, `/apps/zoom-backlog?product=${product.id}&item=${item.id}`)}`,
})
