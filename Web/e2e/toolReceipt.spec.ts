/**
 * The tools behind a finished reply and the reply's own actions: both can be on show and neither
 * covers the other. In the demo only, with tools played into an open conversation.
 */
import { expect, type Locator, type Page, test } from '@playwright/test'
import type { AppModel } from '../src/model/AppModel'

const arabic = 'لقيت الصفحة المطلوبة وراجعت المحتوى.\n\nفيه خطوة واحدة ما اشتغلتش، والباقي تمام.'
const english = 'I found the page and checked what it says. One step didn’t work; the rest is fine.'

/** A whole turn at once: four kinds of tool, one of which fails once, then `reply`. */
async function playTurn(page: Page, reply: string) {
  await page.evaluate((reply) => {
    const gateway = (window as unknown as { usualBot: AppModel }).usualBot.active
    if (!gateway?.isDemo || !gateway.visibleContactId) throw new Error('Expected an open demo conversation')
    const thread = gateway.thread(gateway.visibleContactId)
    const say = (type: string, payload: Record<string, unknown>) => thread.apply(thread.demoEvent(type, payload))
    thread.state.beginTurn()
    thread.update()
    const tools = ['skill_view', 'mcp__harbor__search_site_catalog', 'mcp__harbor__open_page', 'terminal', 'web_search']
    for (const [index, name] of tools.entries()) {
      say('tool.start', { tool_id: `receipt-${index}`, name, context: '/private/notes.md' })
      say('tool.complete', { tool_id: `receipt-${index}`, ...(name === 'terminal' ? { result: { output: 'failed', exit_code: 1 } } : {}) })
    }
    say('message.delta', { text: reply })
    say('message.complete', {})
  }, reply)
}

async function openSession(page: Page) {
  await page.goto('/g/demo-work/c/ops')
  await page.getByRole('group', { name: 'Conversation mode' }).getByRole('button', { name: 'Sessions', exact: true }).click()
  await page.getByRole('complementary', { name: 'Sessions', exact: true }).getByRole('button', { name: 'New session', exact: true }).click()
  const main = page.getByRole('main')
  const first = main.getByRole('textbox', { name: 'First message' })
  await first.fill('راجع الصفحة')
  await first.press('Enter')
  const stop = main.getByRole('button', { name: 'Stop reply' })
  await stop.click()
  await expect(stop).toBeHidden()
}

async function openBot(page: Page) {
  await page.goto('/g/demo-work/c/tutor')
  await expect(page.getByRole('main', { name: 'Tutor' }).getByRole('log')).toBeVisible()
}

function lastReply(page: Page) {
  const block = page.getByRole('main').locator('[data-row-id]').filter({ has: page.locator('[data-tool-receipt]') }).last()
  return {
    message: block.locator('.message-row'),
    words: block.locator('[data-message-words]').last(),
    actions: block.locator('.message-actions'),
    receipt: block.locator('[data-tool-receipt]'),
    line: block.locator('[data-tool-receipt] button')
  }
}

const boxOf = async (part: Locator) => (await part.boundingBox())!

async function expectApart(one: Locator, other: Locator) {
  const [a, b] = [await boxOf(one), await boxOf(other)]
  const across = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
  const down = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
  expect(across > 0 && down > 0, `${JSON.stringify(a)} meets ${JSON.stringify(b)}`).toBe(false)
}

for (const [place, open] of [['a session', openSession], ['a Bot’s chat', openBot]] as const) {
  for (const width of [1280, 1000, 720]) {
    for (const [language, reply] of [['Arabic', arabic], ['English', english]] as const) {
      test(`${place} at ${width} px: the actions of a reply in ${language} keep clear of its tools`, async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' })
        await page.setViewportSize({ width: 1280, height: 800 })
        await open(page)
        await page.setViewportSize({ width, height: 800 })
        await playTurn(page, reply)
        const { message, words, actions, receipt, line } = lastReply(page)
        await expect(line).toHaveAccessibleName('Used 4 tools, 1 call didn’t work')
        await line.scrollIntoViewIfNeeded()
        const under = async () => (await boxOf(line)).y - (await boxOf(words)).y
        const before = await under()

        await words.hover()
        await expect(actions).toHaveCSS('opacity', '1')
        await expectApart(actions, line)
        // Showing them moves nothing.
        expect(await under()).toBeCloseTo(before, 1)

        // The pointer reaches them without their going, and they take the click.
        const more = message.getByRole('button', { name: 'More', exact: true })
        await more.hover()
        await expect(actions).toHaveCSS('opacity', '1')
        await more.click()
        await expect(page.getByRole('menu')).toBeVisible()
        await page.keyboard.press('Escape')
        // The keyboard shows them too, as focus comes back to More.
        await expect(more).toBeFocused()
        await expect(actions).toHaveCSS('opacity', '1')
        await expectApart(actions, line)

        // The line takes its own click, and what it opens keeps clear as well.
        await line.click()
        await expect(line).toHaveAttribute('aria-expanded', 'true')
        const list = receipt.getByRole('list', { name: 'Tools used' })
        await expect(list).toContainText('Search site catalog')
        await expect(list).not.toContainText('notes.md')
        await words.hover()
        await expect(actions).toHaveCSS('opacity', '1')
        await expectApart(actions, line)
        await expectApart(actions, list)
      })
    }
  }
}

test('the line opens and closes from the keyboard', async ({ page }) => {
  await openBot(page)
  await playTurn(page, english)
  const { line, receipt } = lastReply(page)
  await line.focus()
  await page.keyboard.press('Enter')
  await expect(receipt.getByRole('list', { name: 'Tools used' })).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(receipt.getByRole('list', { name: 'Tools used' })).toHaveCount(0)
  await expect(line).toBeFocused()
})

test('on a phone the line fits and takes a finger', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await openBot(page)
  await playTurn(page, arabic)
  const { line } = lastReply(page)
  await line.scrollIntoViewIfNeeded()
  const box = await boxOf(line)
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(320)
  await line.click()
  await expect(line).toHaveAttribute('aria-expanded', 'true')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})
