/** Stands in for the dashboard's app SDK, which exists only inside Kiro Crew: the page's calls go to `server`. */
type Method = 'get' | 'put'
export const server: { answer: (method: Method, path: string, body?: unknown) => Promise<unknown> } = {
  answer: async () => {
    throw new Error('no answer set')
  },
}
const api = {
  get: (path: string) => server.answer('get', path),
  put: (path: string, body: unknown) => server.answer('put', path, body),
}

export const useAppApi = () => api
export const useAppInfo = () => ({ active: true })
export const useChatLauncher = () => ({ openChat: () => {} })
