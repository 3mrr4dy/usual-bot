/**
 * Quoting part of a message, in demo mode: the Quote button beside picked words, in a Bot's chat and
 * in sessions, with a mouse and by touch.
 */
import { expect, type Locator, type Page, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  // Someone editing the source would reload the page in the middle of a selection.
  await page.routeWebSocket(/\?token=/, () => {})
})

const quoteButton = (page: Page) => page.getByRole('button', { name: /^Quote from / })
const quotes = (page: Page) => page.getByRole('main').getByRole('group', { name: 'Quotes in your message' })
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
  const box = page.getByRole('main').getByRole('textbox')
  await expect(box).toBeEditable()
  await box.fill(text)
  await box.press('Enter')
  await expect(page).toHaveURL((url) => /\/sessions\/[^/]+$/.test(url.pathname) && url.href !== before)
  const message = page.getByRole('main').getByRole('article', { name: /^You,/ }).first()
  await expect(message).toBeVisible()
  return message
}

test.describe('with a mouse', () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  test('dragging over words in a Bot’s chat offers Quote, which sends exactly them', async ({ page }) => {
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
    await expect(button).toHaveAccessibleName('Quote from Tutor')
    expect(await picked(page)).toBe(words)
    const place = (await button.boundingBox())!
    expect(place.y + place.height).toBeLessThanOrEqual(top)
    expect(Math.abs(place.x + place.width / 2 - (left + right) / 2)).toBeLessThan(6)

    await button.click()
    await expect(button).toHaveCount(0)
    await expect(quotes(page).getByRole('button', { name: `Tutor: ${words}`, exact: true })).toBeVisible()
    await expect(main.getByRole('textbox')).toBeFocused()
    expect(await picked(page)).toBe('')

    await page.keyboard.type('Who is that?')
    await page.keyboard.press('Enter')
    const sent = main.getByRole('article', { name: /^You, / }).last()
    await expect(sent).toContainText('Who is that?')
    await expect(sent.getByRole('button', { name: `Tutor: ${words}`, exact: true })).toBeVisible()
    await expect(quotes(page)).toHaveCount(0)
  })

  test('Escape hides it and keeps the words to copy; ✕ takes the quote back', async ({ page }) => {
    const { main, reply } = await openTutor(page)
    await main.getByRole('textbox').fill('My draft')
    await pick(reply, 'Your neighbour')
    await expect(quoteButton(page)).toBeVisible()
    const copied = page.evaluate(() => new Promise<string>((done) => document.addEventListener('copy', (event) => done(event.defaultPrevented ? 'taken' : String(window.getSelection())), { once: true })))
    await page.evaluate(() => document.execCommand('copy'))
    expect(await copied).toBe('Your neighbour')
    await page.keyboard.press('Escape')
    await expect(quoteButton(page)).toHaveCount(0)
    expect(await picked(page)).toBe('Your neighbour')

    await pick(reply, 'neighbour asks')
    await quoteButton(page).click()
    await quotes(page).getByRole('button', { name: 'Don’t reply to Tutor' }).click()
    await expect(quotes(page)).toHaveCount(0)
    await expect(main.getByRole('textbox')).toHaveValue('My draft')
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
    await expect(quoteButton(page)).toHaveAccessibleName('Quote from your message')
    await quoteButton(page).click()
    const chip = quotes(page).getByRole('button', { name: `You: ${words}`, exact: true })
    await expect(chip).toBeVisible()

    await sessionSaying(page, 'Another session')
    await expect(quotes(page)).toHaveCount(0)
    await expect(quoteButton(page)).toHaveCount(0)
    await page.goBack()
    await expect(page).toHaveURL(first)
    await expect(chip).toBeVisible()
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
    await expect.poll(async () => (await button.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44)
    const place = (await button.boundingBox())!
    expect(place.height).toBeGreaterThanOrEqual(44)
    expect(place.x).toBeGreaterThanOrEqual(0)
    expect(place.x + place.width).toBeLessThanOrEqual(390)
    expect(place.y).toBeGreaterThanOrEqual((await boxOf(reply, 'Your neighbour')).bottom)
    await button.tap()
    await expect(quotes(page).getByRole('button', { name: 'Tutor: Your neighbour', exact: true })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  })
})
