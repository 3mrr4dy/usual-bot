/**
 * Port of UsualUI/Settings/AppPreferences.swift's chat keys (`advancedView`, `showRoutineResults`,
 * `commandReturnToSend`): which view the app shows and how chats show and send, kept per browser.
 * Views read them with `useChatPreferences()` and follow a change at once; words written where
 * nothing watches, such as a notification's, read `chatPreferences.advancedView` directly.
 *
 * The two views (HermesKit's AppView): Simple, the default, shows what Bots say and what they need
 * from you; Advanced also shows how they work: commands, tool steps, branches, models and tokens.
 * Simple hides the lines for tools a Bot used (`TranscriptItem.isToolActivity`), which the old
 * "Show what Bots do with tools" switch did.
 */
import { local } from '@/lib/storage'
import { Observable, useModel } from '@/model/observable'

export const chatPreferenceKeys = {
  /** On: the Advanced view. Unset until you pick one, which "You're in" asks (`viewChosen`). */
  advancedView: 'advancedView',
  /** One-to-one chats normally deliver whole messages. Sessions always stream. */
  streamBotReplies: 'streamBotReplies',
  instantSessionStream: 'instantSessionStream',
  reducedMotion: 'reducedMotion',
  wideSessions: 'wideSessions',
  /** Off: a routine's result folds into one line you click to read (`RoutineLine`). */
  showsRoutineResults: 'showRoutineResults',
  /** On: ⌘Return (Ctrl+Return off a Mac) sends and Return adds a line. The Mac's only. */
  commandReturnToSend: 'commandReturnToSend',
  /** Off: replies show no cards for the pages they link to (`LinkPreviewRow`). On by default, as on the Mac. */
  showsLinkPreviews: 'linkPreviews'
} as const

export type ChatPreference = keyof typeof chatPreferenceKeys

export class ChatPreferences extends Observable {
  get instantSessionStream(): boolean {
    return local.get(chatPreferenceKeys.instantSessionStream) === '1'
  }

  get reducedMotion(): boolean {
    return local.get(chatPreferenceKeys.reducedMotion) === '1'
  }

  get wideSessions(): boolean {
    return local.get(chatPreferenceKeys.wideSessions) === '1'
  }

  /** Refreshes readers after a change in another tab. */
  reload() {
    this.changed()
  }

  get streamBotReplies(): boolean {
    return local.get(chatPreferenceKeys.streamBotReplies) === '1'
  }

  get advancedView(): boolean {
    return local.get(chatPreferenceKeys.advancedView) === '1'
  }

  /** Whether a view was picked in this browser, so "You're in" doesn't ask again. */
  get viewChosen(): boolean {
    return local.get(chatPreferenceKeys.advancedView) !== null
  }

  get showsRoutineResults(): boolean {
    return local.get(chatPreferenceKeys.showsRoutineResults) !== '0'
  }

  get showsLinkPreviews(): boolean {
    return local.get(chatPreferenceKeys.showsLinkPreviews) !== '0'
  }

  get commandReturnToSend(): boolean {
    return local.get(chatPreferenceKeys.commandReturnToSend) === '1'
  }

  set(preference: ChatPreference, on: boolean) {
    // Picking the view it's already in still counts as picking it (`viewChosen`).
    if (this[preference] === on && (preference !== 'advancedView' || this.viewChosen)) return
    local.set(chatPreferenceKeys[preference], on ? '1' : '0')
    this.changed()
  }
}

export const chatPreferences = new ChatPreferences()

/** Apply before the first paint. Changes in another tab use the same path as the settings form. */
export function watchChatPreferences() {
  const apply = () => {
    document.documentElement.toggleAttribute('data-wide-sessions', chatPreferences.wideSessions)
    document.documentElement.toggleAttribute('data-reduced-motion', chatPreferences.reducedMotion)
  }
  const keys = new Set(Object.values(chatPreferenceKeys).map(key => 'usualbot.' + key))
  const sync = (event: StorageEvent) => {
    if (event.key === null || keys.has(event.key)) chatPreferences.reload()
  }
  apply()
  const unsubscribe = chatPreferences.subscribe(apply)
  window.addEventListener('storage', sync)
  return () => {
    unsubscribe()
    window.removeEventListener('storage', sync)
  }
}

export function useChatPreferences(): ChatPreferences {
  return useModel(chatPreferences)
}
