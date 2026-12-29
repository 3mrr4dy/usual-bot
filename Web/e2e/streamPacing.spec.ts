/**
 * A long reply written live, in Arabic and English with a list and code: it can be read further up
 * while it grows, and it ends whole and once.
 */
import { expect, type Page, test } from '@playwright/test'
import type { AppModel } from '../src/model/AppModel'

const main = (page: Page) => page.getByRole('main', { name: 'Tutor' })
const log = (page: Page) => main(page).getByRole('log')
const running = (page: Page) => log(page).locator('article[aria-busy=true]')
const top = (page: Page) => log(page).evaluate((element) => element.scrollTop)
const fromEnd = (page: Page) => log(page).evaluate((element) => element.scrollHeight - element.clientHeight - element.scrollTop)
/** How often the conversation says `text`. */
const times = (page: Page, text: string) => log(page).evaluate((element, text) => (element.textContent ?? '').split(text).length - 1, text)

async function emit(page: Page, type: string, text = '') {
  await page.evaluate(({ type, text }) => {
    const gateway = (window as unknown as { usualBot: AppModel }).usualBot.active
    if (!gateway?.isDemo || !gateway.visibleContactId) throw new Error('Expected an open demo conversation')
    const thread = gateway.thread(gateway.visibleContactId)
    if (type === 'begin') {
      thread.state.beginTurn()
      thread.update()
    } else thread.apply(thread.demoEvent(type, { text }))
  }, { type, text })
}

/** Sends `text` in pieces that ignore words and lines, as a model's do. */
async function write(page: Page, text: string) {
  for (let at = 0; at < text.length; at += 23) {
    await emit(page, 'message.delta', text.slice(at, at + 23))
    await page.waitForTimeout(15)
  }
}

const opening = 'دي بداية الرد الطويل.'
const paragraph = 'الجملة دي فيها كلام عربي مع React و TypeScript في نفس السطر، and then it goes on in English before it ends.'
const start = `${opening}\n\n${Array.from({ length: 6 }, () => paragraph).join('\n\n')}\n\n`
const points = ['أول نقطة pacing-one', 'تاني نقطة pacing-two', 'Third point pacing-three']
const code = 'const pacingTotal = 42'
const ending = 'وهنا نهاية الرد, the pacing end.'
const rest = `${points.map((point) => `- ${point}`).join('\n')}\n\n\`\`\`ts\n${code}\n\`\`\`\n\n${paragraph}\n\n${ending}`

test.use({ viewport: { width: 1200, height: 620 } })

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test.describe(`motion: ${reducedMotion}`, () => {
    test.use({ contextOptions: { reducedMotion } })

    test('a long mixed reply keeps your place and ends once', async ({ page }) => {
      test.setTimeout(60_000)
      await page.addInitScript(() => localStorage.setItem('usualbot.streamBotReplies', '1'))
      // Someone editing the source would reload the page in the middle of a reply.
      await page.routeWebSocket(/\?token=/, () => {})
      await page.goto('/g/demo-work/c/tutor')
      await expect.poll(() => log(page).locator('[data-row-id]').count(), { timeout: 30_000 }).toBeGreaterThan(3)
      await expect.poll(() => fromEnd(page)).toBeLessThanOrEqual(1)

      await emit(page, 'begin')
      await write(page, start)
      await expect(running(page)).toContainText(opening)

      // Up to read, while the rest is still coming.
      await log(page).hover()
      await page.mouse.wheel(0, -200)
      await expect.poll(() => fromEnd(page)).toBeGreaterThan(150)
      await page.waitForTimeout(400)
      const place = await top(page)
      await write(page, rest)
      expect(Math.abs((await top(page)) - place)).toBeLessThanOrEqual(1)

      await emit(page, 'message.complete')
      await expect(running(page)).toHaveCount(0, { timeout: 15_000 })
      await expect(main(page).locator('.working-row')).toHaveCount(0)
      expect(Math.abs((await top(page)) - place)).toBeLessThanOrEqual(1)
      for (const once of [opening, ...points, code, ending]) expect(await times(page, once), once).toBe(1)
      expect(await times(page, paragraph)).toBe(7)

      await main(page).getByRole('button', { name: /^Jump to latest message/ }).click()
      await expect.poll(() => fromEnd(page)).toBeLessThanOrEqual(1)
      await expect(log(page).getByText(ending)).toBeInViewport()
    })
  })
}
