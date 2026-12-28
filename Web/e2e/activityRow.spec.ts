/** Everything under way in a chat is one short row above its message box, in the demo only. */
import { expect, type Page, test } from '@playwright/test'

const row = (page: Page) => page.getByRole('group', { name: 'Chat activity' })
const goalRow = (page: Page) => page.getByRole('dialog').getByRole('button', { name: /^Goal: / })
const box = (page: Page) => page.getByRole('main').locator('.composer-box')

for (const [width, height] of [[1200, 760], [390, 844], [320, 640]] as const) {
  test(`Ops keeps its box in sight under one row at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.goto('/g/demo-work/c/ops')
    const running = row(page).getByRole('button', { name: /^In progress: / })
    await expect(running).toBeVisible()
    await expect(row(page).getByRole('button')).toHaveCount(2)

    const status = (await row(page).boundingBox())!
    const before = (await box(page).boundingBox())!
    expect(status.height).toBeLessThanOrEqual(44)
    expect(before.y).toBeGreaterThanOrEqual(status.y + status.height)
    expect(before.y - status.y).toBeLessThanOrEqual(50)
    expect(before.y + before.height).toBeLessThanOrEqual(height)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)

    // Its panel floats over the chat: nothing under it moves.
    await running.click()
    await goalRow(page).click()
    const panel = page.getByRole('dialog')
    await expect(panel.getByRole('button', { name: 'Stop the goal' })).toBeInViewport({ ratio: 1 })
    expect(await box(page).boundingBox()).toEqual(before)
    await page.keyboard.press('Escape')
    await expect(panel).toHaveCount(0)
    await expect(running).toBeFocused()
  })
}

test('stops and continues a goal from its chip', async ({ page }) => {
  await page.goto('/g/demo-work/c/ops')
  await row(page).getByRole('button', { name: /^In progress: / }).click()
  await goalRow(page).click()
  await page.getByRole('button', { name: 'Stop the goal' }).click()
  await row(page).getByRole('button', { name: /^Goal stopped: / }).click()
  // The Stop held the queue, which now comes first with its Resume.
  await expect(row(page).getByRole('button', { name: 'Resume the held messages' })).toBeVisible()
  await page.getByRole('button', { name: 'Continue the goal' }).click()
  await expect(row(page).getByRole('button', { name: /^In progress: / })).toBeVisible()
})

test('editing a queued message puts it in the box and the keyboard with it', async ({ page }) => {
  await page.goto('/g/demo-work/c/ops')
  await row(page).getByRole('button', { name: 'Queued messages, 2' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Edit', exact: true }).first().click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('main').getByRole('textbox', { name: 'Message Ops' })).toHaveValue('Then check the same on db-2.')
  await expect(page.getByRole('main').getByRole('textbox', { name: 'Message Ops' })).toBeFocused()
  await expect(row(page).getByRole('button', { name: 'Queued messages, 1' })).toBeVisible()
})

test('at rest nothing stands above the box, in a chat or a room', async ({ page }) => {
  for (const path of ['c/scribe', 'r/launch']) {
    await page.goto(`/g/demo-work/${path}`)
    await expect(box(page)).toBeVisible()
    await expect(row(page)).toHaveCount(0)
  }
})

test.describe('a narrow phone', () => {
  test.use({ viewport: { width: 320, height: 640 }, hasTouch: true })

  test('keeps what doesn’t fit behind +N, each still a tap away', async ({ page }) => {
    await page.goto('/g/demo-work/c/ops')
    await row(page).getByRole('button', { name: /^In progress: / }).tap()
    await goalRow(page).tap()
    await page.getByRole('button', { name: 'Stop the goal' }).tap()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    // The held queue says so in full, and the rest makes way.
    await expect(row(page).getByRole('button', { name: '2 messages held' })).toBeVisible()
    await row(page).getByRole('button', { name: '2 more' }).tap()
    const sheet = page.getByRole('dialog')
    await expect(sheet.locator('.ui-grabber, .status-grip')).toHaveCount(1)
    await sheet.getByRole('button', { name: /^Goal stopped: / }).tap()
    await expect(sheet.getByRole('button', { name: 'Continue the goal' })).toBeInViewport({ ratio: 1 })
    await sheet.getByRole('button', { name: 'Back' }).tap()
    await expect(sheet.getByRole('button', { name: '2 background tasks' })).toBeVisible()
  })
})
