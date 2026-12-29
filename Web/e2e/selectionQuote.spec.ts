/**
 * Adding part of a message to yours, in demo mode: Add to chat over picked words, and the quote it
 * leaves among your own, in a Bot's chat and in sessions, with a mouse and by touch.
 */
import { expect, type Locator, type Page, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  // Someone editing the source would reload the page in the middle of a selection.
  await page.routeWebSocket(/\?token=/, () => {})
})

const quoteButton = (page: Page) => page.getByRole('button', { name: /^Add to chat/ })
const box = (page: Page) => page.getByRole('main').getByRole('textbox')
/** The quotes in the message box, drawn under the field's own words. */
const quotes = (page: Page) => page.getByRole('main').locator('.inline-quote')
/** The box's text, with its invisible marks out and its fixed spaces as plain ones. */
const written = async (page: Page) => (await box(page).inputValue()).replace(/[\u2007\u202f\u2060\u2066-\u2069]/g, '').replace(/\u00a0/g, ' ')
const card = (page: Page) => page.getByRole('dialog', { name: /^Quote from / })
const picked = (page: Page) => page.evaluate(() => window.getSelection()?.toString() ?? '')

/** Where `words` are inside `within`, as the page's text nodes have them. */
async function boxOf(within: Locator, words: string) {
  await within.scrollIntoViewIfNeeded()
  return within.evaluate((element, text) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const start = node.textContent!.indexOf(text)
      if (start < 0) continue
      const range = document.createRange()
      range.setStart(node, start)
      range.setEnd(node, start + text.length)
      const { left, right, top, bottom } = range.getBoundingClientRect()
      return { left, right, top, bottom }
    }
    throw new Error(`No “${text}” here`)
  }, words)
}

/** Picks `words` as Shift and the arrows, or a finger's handles, would leave them. */
async function pick(within: Locator, words: string) {
  await within.scrollIntoViewIfNeeded()
  await within.evaluate((element, text) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const start = node.textContent!.indexOf(text)
      if (start >= 0) return window.getSelection()!.setBaseAndExtent(node, start, node, start + text.length)
    }
    throw new Error(`No “${text}” here`)
  }, words)
}

async function openTutor(page: Page) {
  await page.goto('/g/demo-work/c/tutor')
  const main = page.getByRole('main', { name: 'Tutor' })
  const reply = main.getByRole('article', { name: /^Tutor, / }).filter({ hasText: 'Your neighbour asks' }).last()
  await expect(reply).toBeVisible({ timeout: 30_000 })
  return { main, reply }
}

/** Opens a new session and says `text` in it. */
async function sessionSaying(page: Page, text: string) {
  const before = page.url()
  await page.getByRole('complementary', { name: 'Sessions', exact: true }).getByRole('button', { name: 'New session', exact: true }).click()
  await expect(box(page)).toBeEditable()
  await box(page).fill(text)
  await box(page).press('Enter')
  await expect(page).toHaveURL((url) => /\/sessions\/[^/]+$/.test(url.pathname) && url.href !== before)
  const message = page.getByRole('main').getByRole('article', { name: /^You,/ }).first()
  await expect(message).toBeVisible()
  return message
}

test.describe('with a mouse', () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  test('dragging over words in a Bot’s chat offers Add to chat, which puts them in your message and sends exactly them', async ({ page }) => {
    const { main, reply } = await openTutor(page)
    const words = 'Your neighbour'
    const { left, right, top, bottom } = await boxOf(reply, words)
    const middle = (top + bottom) / 2
    await page.mouse.move(left + 1, middle)
    await page.mouse.down()
    await page.mouse.move((left + right) / 2, middle, { steps: 4 })
    await expect(quoteButton(page)).toHaveCount(0)
    await page.mouse.move(right - 1, middle, { steps: 4 })
    await page.mouse.up()

    const button = quoteButton(page)
    await expect(button).toHaveAccessibleName('Add to chat, from Tutor')
    expect(await picked(page)).toBe(words)
    // Measure the resting gap after the pill's entrance, even on a busy frame.
    await button.evaluate(async el => { await Promise.allSettled(el.getAnimations().map(animation => animation.finished)) })
    const place = (await button.boundingBox())!
    expect(top - place.y - place.height).toBeGreaterThan(3)
    expect(top - place.y - place.height).toBeLessThan(7)
    expect(Math.abs(place.x + place.width / 2 - (left + right) / 2)).toBeLessThan(6)

    await button.click()
    await expect(button).toHaveCount(0)
    await expect(quotes(page)).toHaveCount(1)
    expect(await written(page)).toBe(`“${words}” `)
    await expect(box(page)).toBeFocused()
    // On the field's own line, with no block over it.
    await expect(main.getByRole('group', { name: 'Quotes in your message' })).toHaveCount(0)
    const [field, quote] = [(await box(page).boundingBox())!, (await quotes(page).boundingBox())!]
    expect(quote.y).toBeGreaterThanOrEqual(field.y - 1)
    expect(quote.y + quote.height).toBeLessThanOrEqual(field.y + field.height + 1)
    expect(await picked(page)).toBe('')

    await page.keyboard.type('Who is that?')
    await page.keyboard.press('Enter')
    const sent = main.getByRole('article', { name: /^You, / }).last()
    await expect(sent).toContainText('Who is that?')
    await expect(sent.getByRole('button', { name: `Tutor: ${words}`, exact: true })).toBeVisible()
    await expect(quotes(page)).toHaveCount(0)
  })

  test('Escape hides it and keeps the words to copy', async ({ page }) => {
    const { reply } = await openTutor(page)
    await pick(reply, 'Your neighbour')
    await expect(quoteButton(page)).toBeVisible()
    const copied = page.evaluate(() => new Promise<string>((done) => document.addEventListener('copy', (event) => done(event.defaultPrevented ? 'taken' : String(window.getSelection())), { once: true })))
    await page.evaluate(() => document.execCommand('copy'))
    expect(await copied).toBe('Your neighbour')
    await page.keyboard.press('Escape')
    await expect(quoteButton(page)).toHaveCount(0)
    expect(await picked(page)).toBe('Your neighbour')
  })

  test('quotes go in at the cursor, and Backspace, undo and the arrows take each as one', async ({ page }) => {
    const { reply } = await openTutor(page)
    await box(page).fill('Is right?')
    for (let step = 0; step < 6; step += 1) await page.keyboard.press('ArrowLeft')
    await pick(reply, 'Your neighbour')
    await quoteButton(page).click()
    await expect.poll(() => written(page)).toBe('Is “Your neighbour” right?')
    await pick(reply, 'asks')
    await quoteButton(page).click()
    await expect.poll(() => written(page)).toBe('Is “Your neighbour” “asks” right?')
    await expect(quotes(page)).toHaveCount(2)

    // The space it came with, then all of it.
    await page.keyboard.press('Backspace')
    await expect.poll(() => written(page)).toBe('Is “Your neighbour” “asks”right?')
    await page.keyboard.press('Backspace')
    await expect.poll(() => written(page)).toBe('Is “Your neighbour” right?')
    await expect(quotes(page)).toHaveCount(1)
    await page.keyboard.press('ControlOrMeta+z')
    await expect.poll(() => written(page)).toBe('Is “Your neighbour” “asks”right?')
    await expect(quotes(page)).toHaveCount(2)
    await page.keyboard.press('ControlOrMeta+z')
    await expect.poll(() => written(page)).toBe('Is “Your neighbour” “asks” right?')
    // Over the space, then over the quote in one step.
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.type('or ')
    await expect.poll(() => written(page)).toBe('Is “Your neighbour” or “asks” right?')
    await expect(quotes(page)).toHaveCount(2)
  })

  test('a long quote shows a few words, all of it when pressed, and goes in full', async ({ page }) => {
    await page.goto('/g/demo-work/sessions')
    const words = 'The deploy waits for the last check, then moves traffic over in three steps'
    const message = await sessionSaying(page, `${words}. Fine?`)
    await pick(message, words)
    await quoteButton(page).click()
    await expect.poll(() => written(page)).toBe('“The deploy waits for…” ')
    const { x, y, width, height } = (await quotes(page).boundingBox())!
    await page.mouse.click(x + width / 2, y + height / 2)
    await expect(card(page)).toContainText(words)
    await card(page).getByRole('button', { name: 'Remove' }).click()
    await expect(quotes(page)).toHaveCount(0)
    await expect(box(page)).toHaveValue('')

    await pick(message, words)
    await quoteButton(page).click()
    await expect(quotes(page)).toHaveCount(1)
    await page.keyboard.press('Alt+ArrowDown')
    await expect(card(page)).toContainText(words)
    await page.keyboard.press('Escape')
    await expect(card(page)).toHaveCount(0)
    await expect(box(page)).toBeFocused()
    await page.keyboard.type('Why three?')
    await page.keyboard.press('Enter')
    const sent = page.getByRole('main').getByRole('article', { name: /^You[,r]/ }).filter({ hasText: 'Why three?' })
    await expect(sent).toContainText(words)
  })

  test('words of two messages aren’t offered as a quote', async ({ page }) => {
    const { main, reply } = await openTutor(page)
    await pick(reply, 'Your neighbour')
    await expect(quoteButton(page)).toBeVisible()
    await main.getByRole('log').evaluate((log) => {
      const words = [...log.querySelectorAll('[data-quote-author]')].flatMap((row) => row.querySelector('[data-message-words]') ?? []).slice(-2)
      window.getSelection()!.setBaseAndExtent(words[0], 0, words[1], words[1].childNodes.length)
    })
    await expect(quoteButton(page)).toHaveCount(0)
    await page.waitForTimeout(400)
    await expect(quoteButton(page)).toHaveCount(0)
  })

  test('mixed Arabic is quoted as it reads, and stays with its own session', async ({ page }) => {
    await page.goto('/g/demo-work/sessions')
    const message = await sessionSaying(page, 'شغّل deploy.sh بعد خمس دقائق وراجع النتيجة')
    const first = page.url()
    const words = 'deploy.sh بعد خمس'
    await pick(message, words)
    await expect(quoteButton(page)).toHaveAccessibleName('Add to chat, from your message')
    await quoteButton(page).click()
    await expect.poll(() => written(page)).toBe(`“${words}” `)

    await sessionSaying(page, 'Another session')
    await expect(quotes(page)).toHaveCount(0)
    await expect(quoteButton(page)).toHaveCount(0)
    await page.goBack()
    await expect(page).toHaveURL(first)
    await expect(quotes(page)).toHaveCount(1)
    expect(await written(page)).toBe(`“${words}” `)
  })
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, colorScheme: 'dark', contextOptions: { reducedMotion: 'reduce' } })

  test('it sits under the words, big enough for a finger, and a tap quotes them', async ({ page }) => {
    const { reply } = await openTutor(page)
    // The finger that opened the menu and moved the handles.
    await reply.locator('p').first().dispatchEvent('pointerdown', { pointerType: 'touch', button: 0, bubbles: true })
    await pick(reply, 'Your neighbour')
    await reply.locator('p').first().dispatchEvent('pointerup', { pointerType: 'touch', button: 0, bubbles: true })
    const button = quoteButton(page)
    await expect(button).toBeVisible()
    const place = (await button.boundingBox())!
    // It shows 36 px and takes a finger's 44.
    const taken = await button.evaluate((element) => {
      const { left, width, top, bottom } = element.getBoundingClientRect()
      return [top - 3, bottom + 3].every((y) => document.elementFromPoint(left + width / 2, y) === element)
    })
    expect(taken).toBe(true)
    expect(place.x).toBeGreaterThanOrEqual(0)
    expect(place.x + place.width).toBeLessThanOrEqual(390)
    expect(place.y).toBeGreaterThanOrEqual((await boxOf(reply, 'Your neighbour')).bottom)
    await button.tap()
    await expect(quotes(page)).toBeVisible()
    expect(await written(page)).toBe('“Your neighbour” ')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  })
})
