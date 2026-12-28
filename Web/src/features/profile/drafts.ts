/**
 * What's typed in a profile's fields and not saved yet, for as long as the page is open: closing the
 * profile, going back or opening another chat keeps it, and the profile says there's something unsaved.
 */
import { Observable, useModel } from '@/model/observable'

export type DraftField = 'name' | 'about' | 'instructions'

const askFirst = (event: BeforeUnloadEvent) => event.preventDefault()

class ProfileDrafts extends Observable {
  private texts = new Map<string, string>()
  private key = (gatewayId: string, contactId: string, field: DraftField) => `${gatewayId}\n${contactId}\n${field}`

  get(gatewayId: string, contactId: string, field: DraftField): string | null {
    return this.texts.get(this.key(gatewayId, contactId, field)) ?? null
  }

  /** `null` once it's saved, discarded or typed back to what's there. */
  set(gatewayId: string, contactId: string, field: DraftField, text: string | null) {
    const key = this.key(gatewayId, contactId, field)
    if ((this.texts.get(key) ?? null) === text) return
    if (text === null) this.texts.delete(key)
    else this.texts.set(key, text)
    // The browser asks before a reload or a closed tab loses it.
    if (this.texts.size) window.addEventListener('beforeunload', askFirst)
    else window.removeEventListener('beforeunload', askFirst)
    this.changed()
  }
}

export const profileDrafts = new ProfileDrafts()

/** A field's text: what's typed, or else what's saved. */
export function useDraft(gatewayId: string, contactId: string, field: DraftField, saved: string) {
  const drafts = useModel(profileDrafts)
  const typed = drafts.get(gatewayId, contactId, field)
  const isDirty = typed !== null && typed !== saved
  return {
    text: typed ?? saved,
    isDirty,
    type: (text: string) => drafts.set(gatewayId, contactId, field, text === saved ? null : text),
    clear: () => drafts.set(gatewayId, contactId, field, null)
  }
}
