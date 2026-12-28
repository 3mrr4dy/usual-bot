import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { RoomReplyQuote } from '@/features/rooms/RoomMessageParts'
import { previewDirection, previewText } from '@/features/sidebar/speech'
import type { Contact } from '@/model/contact'

describe('right-to-left text in rows', () => {
  it('takes a paused chat’s direction from its message, not from “Paused”', () => {
    const contact = { id: 'a', name: 'Atlas', activity: 'idle', unreadCount: 0, pausedSince: 1, preview: 'مرحبا بك' } as unknown as Contact
    const preview = previewText(contact)
    expect(preview).toBe('Paused · مرحبا بك')
    expect(previewDirection(contact, preview)).toBe('rtl')
  })

  it('sets a quote’s text direction and isolates its author, leaving the button alone', () => {
    const html = renderToStaticMarkup(createElement(RoomReplyQuote, { author: 'Atlas', text: 'تم إصلاح المشكلة', color: null, onShow: () => undefined }))
    expect(html).toMatch(/<span dir="rtl" class="min-w-0 truncate"><bdi[^>]*>Atlas<\/bdi>/)
    expect(html).not.toMatch(/<button[^>]* dir=/)
  })
})
