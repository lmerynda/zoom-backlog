/** Stands in for the dashboard's app SDK, which exists only inside Kiro Crew: the page's calls go to `server`, its chats to `chats`. */
type Method = 'get' | 'put' | 'post'
export const server: { answer: (method: Method, path: string, body?: unknown) => Promise<unknown> } = {
  answer: async () => {
    throw new Error('no answer set')
  },
}
export const chats = {
  created: [] as { slotKey: string; agent: string; title: string }[],
  opened: [] as { slotKey: string; message?: string; autoSend?: boolean }[],
  sessions: [] as { key: string; running: boolean; waitingForInput: boolean; pendingApproval: object | null; needsFullChat: boolean }[],
}

const api = {
  get: (path: string) => server.answer('get', path),
  put: (path: string, body: unknown) => server.answer('put', path, body),
  post: (path: string, body?: unknown) => server.answer('post', path, body),
}
const info = { name: 'zoom-backlog', active: true }
const navigate = (path: string) => window.history.pushState({}, '', path)
const launcher = {
  createChat: async (chat: (typeof chats.created)[number]) => {
    chats.created.push(chat)
    return chat.slotKey
  },
  openChat: (chat: (typeof chats.opened)[number]) => { chats.opened.push(chat) },
}
export const said: string[] = []
const notify = (words: string) => { said.push(words) }

export const useAppApi = () => api
export const useAppInfo = () => info
export const useNavigate = () => navigate
export const useNotify = () => notify
export const useChatLauncher = () => launcher
export const useHostSessions = () => ({ sessions: chats.sessions })
export const fmtDate = (value: string) => value.slice(0, 10)
export const fmtDateTime = (value: string) => value
export const fmtRelative = (value: string) => `at ${value}`
