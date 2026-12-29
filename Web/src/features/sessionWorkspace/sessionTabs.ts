/** The conversations open as tabs on a gateway: this browser's own, by id. A tab is only a way back; closing one touches no session or draft. */
import { local } from '@/lib/storage'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { GatewayStore } from '@/model/gateway/store'
import { Observable } from '@/model/observable'

const most = 20
const tabsKey = (gateway: string) => 'sessionTabs.' + gateway
GatewayStore.onWipe((gateway) => local.set(tabsKey(gateway), null))

export class SessionTabs extends Observable {
  /** Kept ids, in order. They're shown, and can be opened, only while the gateway lists them. */
  ids: string[] = []
  /** New tab was asked for: the next conversation opens beside the others instead of in the current tab. */
  blank = false
  /** The tabs you were in, the latest last. */
  private visited: string[] = []
  /** Closed since the page loaded. The browser's Back can still reach them. */
  private closed = new Set<string>()

  /** `key` `null` keeps tabs only while the page is open, as the demo does. */
  constructor(private readonly key: string | null) {
    super()
    const stored = key ? local.getJSON<unknown>(key, null) : null
    if (Array.isArray(stored)) this.ids = [...new Set(stored.filter((id): id is string => typeof id === 'string' && id !== ''))].slice(0, most)
  }

  private keep(ids: string[]) {
    this.ids = ids
    for (const id of ids) this.closed.delete(id)
    this.visited = this.visited.filter((id) => ids.includes(id))
    if (this.key) local.setJSON(this.key, ids.length ? ids : undefined)
  }

  /** A tab of its own for `id`, after the current one. */
  add(id: string) {
    if (this.ids.includes(id)) return
    const at = this.ids.indexOf(this.visited.at(-1) ?? '')
    const ids = [...this.ids]
    ids.splice(at < 0 ? ids.length : at + 1, 0, id)
    // Past the most, the tab you haven't been in for longest goes.
    if (ids.length > most) {
      const oldest = ids.find((each) => each !== id && !this.visited.includes(each)) ?? this.visited[0]
      ids.splice(ids.indexOf(oldest), 1)
    }
    this.keep(ids)
    this.changed()
  }

  /**
   * `id` is on screen: its own tab if it has one, else in place of the one you were in. `returned`:
   * by the browser's Back or Forward, which open a closed tab again rather than take another's place.
   */
  show(id: string, returned = false) {
    const from = this.visited.at(-1)
    if (!this.ids.includes(id)) {
      if (from && !this.blank && !(returned && this.closed.has(id))) this.keep(this.ids.map((each) => (each === from ? id : each)))
      else this.add(id)
    }
    this.blank = false
    this.visited = [...this.visited.filter((each) => each !== id), id]
    this.changed()
  }

  /** Where closing `id` goes: the tab you were in before it, else the one beside it. */
  before(id: string | null, open: readonly string[]): string | null {
    const back = this.visited.findLast((each) => each !== id && open.includes(each))
    if (back) return back
    const at = id === null ? -1 : open.indexOf(id)
    return open[at + 1] ?? open[at - 1] ?? null
  }

  close(ids: readonly string[]) {
    if (!ids.some((id) => this.ids.includes(id))) return
    for (const id of ids) this.closed.add(id)
    this.keep(this.ids.filter((id) => !ids.includes(id)))
    this.changed()
  }

  setBlank(blank: boolean) {
    if (this.blank === blank) return
    this.blank = blank
    this.changed()
  }
}

const all = new WeakMap<GatewayModel, SessionTabs>()
export function sessionTabsOf(gateway: GatewayModel): SessionTabs {
  let tabs = all.get(gateway)
  if (!tabs) all.set(gateway, (tabs = new SessionTabs(gateway.isDemo ? null : tabsKey(gateway.id))))
  return tabs
}
