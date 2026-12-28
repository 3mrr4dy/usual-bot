/** Arabic, Hebrew and English in one message: which way each part reads (src/features/thread/messageDirection.ts). */
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { MessageMarkdown, PlainText } from '@/features/thread/MessageText'
import { detected } from '@/model/chat/detectedText'

const page = (html: string) => html.replaceAll(/ (?:class|style|data-[\w-]+)="[^"]*"/g, '')
const reply = (text: string) => page(renderToStaticMarkup(createElement(MessageMarkdown, { text })))
const words = (html: string) => html.replaceAll(/<[^>]*>/g, '')

describe('a reply', () => {
  it('follows a language switch at a soft break, keeping neutral paragraphs on the previous side', () => {
    const html = reply('Hello there\n**أهلا** بيك\n\nأرقام اليوم\n\n١٢٣')
    expect(html).toContain('<span dir="ltr">Hello there\n</span>')
    expect(html).toContain('<span dir="rtl"><span>أهلا</span> بيك</span>')
    expect(html).toContain('<p dir="rtl">١٢٣</p>')
    expect(reply('تقرير اليوم  \nAll checks passed.')).not.toContain('<br')
  })

  it('gives each heading, paragraph and quote its own direction', () => {
    const html = reply('# مرحبا\n\nHello there\n\nשלום עולם\n\n> اقتباس قصير')
    expect(html).toContain('<h1 dir="rtl">')
    expect(html).toContain('<p dir="ltr">Hello there')
    expect(html).toContain('<p dir="rtl">שלום')
    expect(html).toContain('<blockquote dir="rtl">')
  })

  it('keeps a list on one side and sets apart an item in the other direction', () => {
    const html = reply('- افتح الملف\n- Save it.\n- أغلق التطبيق')
    expect(html).toContain('<ul dir="rtl">')
    expect(html).toContain('<bdi dir="ltr">Save it.</bdi>')
    expect(html).not.toContain('<li dir=')
  })

  it('turns the columns of a table with Arabic headers', () => {
    const html = reply('| الاسم | السعر |\n|---|---|\n| Basic plan | 5 |')
    expect(html).toContain('<table dir="rtl">')
    expect(html).toContain('<bdi dir="ltr">Basic plan</bdi>')
  })

  it('keeps code and addresses left to right in Arabic words', () => {
    const html = reply('شغّل `pnpm dev` ثم افتح [example.com/a](https://example.com/a)\n\n```\nمرحبا = 1\n```')
    expect(html).toContain('<p dir="rtl">')
    expect(html).toContain('<code dir="ltr">pnpm dev</code>')
    expect(html).toMatch(/<a [^>]*dir="ltr"/)
    expect(html).toContain('<figure dir="ltr">')
  })
})

describe('your own words', () => {
  const text = 'مرحبا\nHello /tmp/a.txt\n\nافتح https://example.com/a الآن'

  it('reads each line in its own direction', () => {
    const html = page(renderToStaticMarkup(createElement(PlainText, { text })))
    expect(html).toContain('<span dir="rtl">مرحبا\n</span>')
    expect(html).toContain('<span dir="ltr">Hello /tmp/a.txt\n</span>')
    expect(html).toMatch(/<a [^>]*dir="ltr"/)
  })

  it('keeps every word and line break', () => {
    expect(words(renderToStaticMarkup(createElement(PlainText, { text })))).toBe(text)
    expect(words(renderToStaticMarkup(createElement(PlainText, { text, items: detected(text, null) })))).toBe(text)
  })
})
