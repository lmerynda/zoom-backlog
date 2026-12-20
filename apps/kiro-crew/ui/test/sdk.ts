/** Stands in for the dashboard's app SDK, which exists only inside Kiro Crew: the page's calls go to `server`, its chats to `chats`. */
type Method = 'get' | 'put' | 'post'
export const server: { answer: (method: Method, path: string, body?: unknown) => Promise<unknown> } = {
  answer: async () => {
    throw new Error('no answer set')
  },
}
export const chats = {
  created: [] as { slotKey: string; agent: string; title?: string }[],
  opened: [] as { slotKey: string; message?: string; autoSend?: boolean }[],
  /** The server each request was made for, as the page tells the backend before it opens the chat. */
  noted: [] as unknown[],
  /** The drafts that a notice's own button hands to a chat. */
  handed: [] as (string | undefined)[],
  /** Every chat of the dashboard. */
  sessions: [] as { key: string; title?: string; running: boolean; waitingForInput: boolean; pendingApproval: object | null; needsFullChat: boolean }[],
  /** The list the page holds is empty while the dashboard loads it. */
  loading: false,
  /** Why the dashboard refuses to make one. */
  refused: null as string | null,
}

const api = {
  get: async (path: string) => (path === '/api/chat/slots' ? chats.sessions.map((one) => ({ ...one, pending_approval_info: one.pendingApproval, needs_full_chat: one.needsFullChat })) : server.answer('get', path)),
  put: async (path: string, body: unknown) => (path === '/apps/zoom-backlog/api/request' ? chats.noted.push(body) : server.answer('put', path, body)),
  post: (path: string, body?: unknown) => server.answer('post', path, body),
}
const info = { name: 'zoom-backlog', active: true }
const navigate = (path: string) => window.history.pushState({}, '', path)
const launcher = {
  createChat: async (chat: (typeof chats.created)[number]) => {
    if (chats.refused) throw new Error(chats.refused)
    chats.created.push(chat)
    const there = chats.sessions.find((one) => one.key === chat.slotKey)
    // As the dashboard does it: a title sent for a chat that is there renames it.
    if (!there) chats.sessions = [...chats.sessions, { key: chat.slotKey, title: chat.title, running: false, waitingForInput: false, pendingApproval: null, needsFullChat: false }]
    else if (chat.title) there.title = chat.title
    return chat.slotKey
  },
  openChat: (chat: (typeof chats.opened)[number]) => { chats.opened.push(chat) },
}
export const said: string[] = []
const notify = (words: string) => { said.push(words) }

/** The dashboard's theme; what it looks like is for the page to read. */
export const theme = { mode: 'dark', accent: 'violet', colorTheme: 'default' }
export const useTheme = () => ({ ...theme })
export const useAppApi = () => api
export const useAppInfo = () => info
export const useNavigate = () => navigate
export const useNotify = () => notify
export const useChatLauncher = () => launcher
export const useHostSessions = () => ({ sessions: chats.loading ? [] : chats.sessions })
export const fmtDate = (value: string) => value.slice(0, 10)
export const fmtDateTime = (value: string) => value
export const fmtRelative = (value: string) => `at ${value}`
