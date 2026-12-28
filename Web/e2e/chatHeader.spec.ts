/** The conversation scrolls behind the name on a wide page, and nothing at its top is covered. Demo mode. */
import { expect, type Page, test } from '@playwright/test'

async function open(page: Page, chat = 'atlas') {
  await page.goto(`/g/demo-work/c/${chat}`)
  const main = page.getByRole('main').first()
  const log = main.getByRole('log')
  await expect(log).toBeVisible()
  await expect(main.getByRole('article').first()).toBeVisible()
  return { main, log, name: main.getByRole('button', { name: /Atlas|Forge|Launch crew/ }).filter({ has: page.getByRole('heading', { level: 1 }) }) }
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

test('a phone keeps the conversation under its bar', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const { log, name } = await open(page)
  const capsule = (await name.boundingBox())!
  await expect(async () => expect((await log.boundingBox())!.y).toBeGreaterThanOrEqual(capsule.y + capsule.height)).toPass()
})
