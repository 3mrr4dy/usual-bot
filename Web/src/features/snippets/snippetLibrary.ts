/**
 * Saved prompts: instructions you send often, kept to put in the message box again. Hermes has
 * nowhere to keep one, so they're this browser's, in localStorage, one entry per gateway, and
 * deleted when the gateway signs out. The demo keeps them only while the page is open.
 */
import { foldForSearch, searchWords } from '@/lib/arabicSearch'
import { local } from '@/lib/storage'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { GatewayStore } from '@/model/gateway/store'
import { Observable } from '@/model/observable'

export interface Snippet {
  id: string
  /** Empty when you gave none: the first line of the text stands in (`snippetTitle`). */
  title: string
  /** Exactly as typed, spaces and line breaks included. */
  text: string
  /** When it was last saved or inserted, which orders the list. */
  usedAt: number
}

export const snippetsKey = (gatewayId: string) => `snippets.${gatewayId}`

function isSnippet(value: unknown): value is Snippet {
  if (typeof value !== 'object' || value === null) return false
  const item = value as Partial<Snippet>
  return typeof item.id === 'string' && typeof item.title === 'string' && typeof item.text === 'string' && typeof item.usedAt === 'number'
}

export function snippetTitle(snippet: Pick<Snippet, 'title' | 'text'>): string {
  return snippet.title.trim() || (snippet.text.trim().split('\n', 1)[0] ?? '').trim()
}

/** The prompts with every word of `query` in their title or text; those with all of it in the title first. */
export function matchingSnippets(snippets: Snippet[], query: string): Snippet[] {
  const words = searchWords(query)
  if (!words.length) return snippets
  const has = (text: string) => {
    const folded = foldForSearch(text)
    return words.every((word) => folded.includes(word))
  }
  const found = snippets.filter((snippet) => has(`${snippet.title}\n${snippet.text}`))
  const titled = new Set(found.filter((snippet) => has(snippetTitle(snippet))))
  return [...found.filter((snippet) => titled.has(snippet)), ...found.filter((snippet) => !titled.has(snippet))]
}

export class SnippetLibrary extends Observable {
  /** Latest used first. */
  items: Snippet[] = []

  /** `gatewayId` `null` keeps them only while the page is open, as the demo does. */
  constructor(private readonly gatewayId: string | null) {
    super()
    this.items = this.read()
  }

  /** Saves a new prompt, or changes the one with `id`. `null` when the browser couldn't keep it. */
  save(id: string | null, title: string, text: string): Snippet | null {
    // Not crypto.randomUUID: it's missing on plain HTTP, which a self-hosted server may use.
    const made: Snippet = {
      id: id ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`,
      title: title.trim(),
      text,
      usedAt: Date.now()
    }
    return this.write([made, ...this.read().filter((item) => item.id !== made.id)]) ? made : null
  }

  remove(id: string): boolean {
    return this.write(this.read().filter((item) => item.id !== id))
  }

  /** Moves a prompt to the top, as you've just inserted it. */
  used(id: string) {
    const items = this.read()
    const found = items.find((item) => item.id === id)
    if (found) this.write([{ ...found, usedAt: Date.now() }, ...items.filter((item) => item !== found)])
  }

  /** Takes up what another tab saved or deleted. */
  reload() {
    this.items = this.read()
    this.changed()
  }

  /** Forgets everything on signing out. */
  clear() {
    this.write([])
  }

  /** Read again before each change, so two tabs don't undo each other's. */
  private read(): Snippet[] {
    if (this.gatewayId === null) return this.items
    const stored = local.getJSON<unknown>(snippetsKey(this.gatewayId), [])
    return Array.isArray(stored) ? stored.filter(isSnippet) : []
  }

  private write(items: Snippet[]): boolean {
    if (this.gatewayId !== null) {
      const key = snippetsKey(this.gatewayId)
      const json = items.length ? JSON.stringify(items) : null
      local.set(key, json)
      // `local` hides a browser that refuses storage or is full; a prompt you saved mustn't vanish.
      if (local.get(key) !== json) return false
    }
    this.items = items
    this.changed()
    return true
  }
}

const saved = new Map<string, SnippetLibrary>()
const demos = new WeakMap<GatewayModel, SnippetLibrary>()

export function snippetsOf(gateway: GatewayModel): SnippetLibrary {
  const found = gateway.isDemo ? demos.get(gateway) : saved.get(gateway.id)
  if (found) return found
  const made = new SnippetLibrary(gateway.isDemo ? null : gateway.id)
  if (gateway.isDemo) demos.set(gateway, made)
  else saved.set(gateway.id, made)
  return made
}

GatewayStore.onWipe((gatewayId) => {
  local.set(snippetsKey(gatewayId), null)
  saved.get(gatewayId)?.clear()
})

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    // A null key: the whole of this site's storage was cleared.
    for (const [id, library] of saved) if (event.key === null || event.key.endsWith(`.${snippetsKey(id)}`)) library.reload()
  })
}
