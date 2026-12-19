import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// The kit exists only inside the dashboard, so the tests put plain stand-ins in its place.
const stand = (file: string) => fileURLToPath(new URL(`./test/${file}`, import.meta.url))

export default defineConfig({
  resolve: {
    alias: [
      { find: 'lucide-react', replacement: stand('icons.tsx') },
      { find: '@kirocrew/app-sdk/ui', replacement: stand('kit.tsx') },
      { find: '@kirocrew/app-sdk', replacement: stand('sdk.ts') },
    ],
  },
  test: { include: ['test/**/*.test.{ts,tsx}'] },
})
