/** The conversation scrolls behind the name on a wide page, and nothing at its top is covered. Demo mode. */
import { expect, type Page, test } from '@playwright/test'

async function open(page: Page, chat = 'atlas') {
  await page.goto(`/g/demo-work/c/${chat}`)
  const main = page.getByRole('main').first()
  const log = main.getByRole('log')
  await expect(log).toBeVisible()
  await expect(main.getByRole('article').first()).toBeVisible()
  return { main, log, name: main.getByRole('button', { name: /Atlas|Forge|Launch crew|Scribe/ }).filter({ has: page.getByRole('heading', { level: 1 }) }) }
}

test.describe('wide page', () => {
  test.use({ viewport: { width: 1200, height: 615 } })

  test('the conversation reaches behind the name and starts below it', async ({ page }) => {
    const { log, main, name } = await open(page)
    const top = (await main.boundingBox())!.y
    expect((await log.boundingBox())!.y).toBeCloseTo(top, 0)
    const capsule = (await name.boundingBox())!
    expect(capsule.height).toBeCloseTo(41, 0)
    // At its very start, the first words are clear of the name.
    await expect(async () => {
      await log.evaluate((element) => (element.scrollTop = 0))
      const first = await log.evaluate((element) => {
        const row = element.querySelector('[data-row-id]')!
        return { top: row.getBoundingClientRect().top, scroll: element.scrollTop }
      })
      expect(first.scroll).toBe(0)
      expect(first.top).toBeGreaterThanOrEqual(capsule.y + capsule.height + 8)
    }).toPass()
  })

  test('between its buttons the bar lets the pointer through', async ({ page }) => {
    const { log, name } = await open(page)
    const capsule = (await name.boundingBox())!
    const hit = (x: number, y: number) => log.evaluate((element, [left, top]) => element.contains(document.elementFromPoint(left, top)), [x, y])
    expect(await hit(capsule.x - 40, capsule.y + 20)).toBe(true)
    expect(await hit(capsule.x + capsule.width / 2, capsule.y + 20)).toBe(false)
    await name.click()
    await expect(page.getByRole('complementary', { name: 'Atlas’s Profile' })).toBeVisible()
  })

  test('a call sits between the name and the conversation, uncovered', async ({ page }) => {
    const { log, main, name } = await open(page)
    await page.keyboard.press('ControlOrMeta+k')
    await page.getByRole('combobox').fill('Voice Call')
    await page.getByRole('option', { name: /Voice Call with Atlas/ }).click()
    const hangUp = main.getByRole('button', { name: /hang up|end/i }).first()
    await expect(hangUp).toBeVisible()
    const capsule = (await name.boundingBox())!
    const call = (await hangUp.boundingBox())!
    expect(call.y).toBeGreaterThanOrEqual(capsule.y + capsule.height)
    expect((await log.boundingBox())!.y).toBeGreaterThanOrEqual(call.y + call.height)
    await hangUp.click()
    await expect(async () => expect((await log.boundingBox())!.y).toBeLessThan(capsule.y)).toPass()
  })

  test('Find opens below the name', async ({ page }) => {
    const { name } = await open(page)
    await page.keyboard.press(process.platform === 'darwin' ? 'Alt+Meta+f' : 'Control+Alt+f')
    const field = page.getByRole('main').first().getByRole('textbox', { name: /find/i }).or(page.getByRole('main').first().getByRole('searchbox')).first()
    await expect(field).toBeVisible()
    const capsule = (await name.boundingBox())!
    await expect(async () => expect((await field.boundingBox())!.y).toBeGreaterThan(capsule.y + capsule.height)).toPass()
  })
})

test('on a phone it also starts below the bar, with the name in the exact middle', async ({ page }) => {
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    const { log, name } = await open(page)
    const capsule = (await name.boundingBox())!
    expect(Math.abs(capsule.x + capsule.width / 2 - width / 2)).toBeLessThanOrEqual(1)
    await expect(async () => {
      await log.evaluate((element) => (element.scrollTop = 0))
      const first = await log.evaluate((element) => ({ top: element.querySelector('[data-row-id]')!.getBoundingClientRect().top, scroll: element.scrollTop }))
      expect(first.scroll).toBe(0)
      expect(first.top).toBeGreaterThanOrEqual(capsule.y + capsule.height + 8)
    }).toPass()
  }
})

test('what’s pinned is a list behind the bar, over no words until you open it', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 760 })
  await open(page, 'scribe')
  await expect(page.getByText(/^Pinned/)).toHaveCount(0)
  await page.getByRole('button', { name: '3 Pinned Messages' }).click()
  await expect(page.locator('.pinned-row')).toHaveCount(3)
  await page.locator('.pinned-row').first().getByRole('button').first().click()
  await expect(page.locator('.pinned-row')).toHaveCount(0)
  await expect(page.locator('.found-row')).toBeInViewport()
})

test('at rest there’s only the name and Share; the pointer or the keyboard brings the rest', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 760 })
  await open(page)
  await page.mouse.move(600, 500)
  const inSight = () => page.locator('.chat-header button').evaluateAll((all) => all.filter((one) => one.getBoundingClientRect().width > 0 && getComputedStyle(one).opacity !== '0').map((one) => one.getAttribute('aria-label') ?? 'name'))
  await expect.poll(inSight).toEqual(['name', 'Share'])
  await page.getByRole('button', { name: 'Share' }).hover()
  await expect.poll(async () => (await inSight()).length).toBeGreaterThan(4)
  await page.mouse.move(600, 500)
  await expect.poll(inSight).toEqual(['name', 'Share'])
  await page.locator('.chat-name').focus()
  await page.keyboard.press('Tab')
  await expect.poll(async () => (await inSight()).length).toBeGreaterThan(4)
})
