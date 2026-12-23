import { useEffect, useState } from 'react'

/**
 * Where the page is opened on claude.ai it can ask Claude, on the reader's own account and after they agree. Anywhere
 * else there is no such thing, and the page never offers it. Nothing is sent until somebody presses the button.
 */
export type Ask = (input: string, options: { signal: AbortSignal; onText: (now: { text: string }) => void; modelTier: 'default' | 'complex'; cache: boolean }) => Promise<{ text: string; truncated: boolean }>
interface Host { use(name: 'sample'): Promise<Ask | null> }

let found: Promise<Ask | null> | undefined
const find = () => (found ??= (async () => { try { return (await (window as { claude?: Partial<Host> }).claude?.use?.('sample')) ?? null } catch { return null } })())

/** Null until it is known that Claude can be asked, and for good where it cannot. */
export function useClaude(): Ask | null {
  const [ask, set] = useState<Ask | null>(null)
  useEffect(() => { let here = true; void find().then((a) => { if (here && a) set(() => a) }); return () => { here = false } }, [])
  return ask
}

/** Codes after which asking again is pointless, so the offer goes away. */
export const GONE = new Set(['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed'])

/** What to tell the reader. Undefined when there is nothing to tell, because they stopped it themselves. */
export function whyNot(e: unknown): string | undefined {
  const { code, reason } = (e ?? {}) as { code?: string; reason?: string }
  switch (code) {
    case 'cancelled': return undefined
    case 'not_granted': return 'Claude was not allowed to read these notes. They were not sent.'
    case 'sampling_disabled': case 'not_declared': case 'capability_disabled': case 'capability_removed': return 'Claude is not available for this account here.'
    case 'rate_limited': return reason === 'usage_limit' ? 'Your Claude usage limit is reached. Try again when it resets.' : 'Claude is busy with other requests from this page. Try again in a minute.'
    case 'prompt_too_large': return 'This is too much text for one request. Take out long lists such as RVTools exports, which are read without Claude, and ask again.'
    case 'session_expired': return 'Sign in to Claude again, then ask once more.'
    case 'refused': return 'Claude declined to read this text.'
    default: return 'The answer did not arrive. Check the connection and ask again.'
  }
}
