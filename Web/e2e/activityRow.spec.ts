/** Everything under way in a chat stands in short strips above its message box, in the demo only. */
import { expect, type Page, test } from '@playwright/test'

const stack = (page: Page) => page.getByRole('group', { name: 'Chat activity' })
const strip = (page: Page, key: string) => stack(page).locator(`.status-strip[data-status=${key}]`)
const box = (page: Page) => page.getByRole('main').locator('.composer-box')
const field = (page: Page) => page.getByRole('main').getByRole('textbox', { name: 'Message Ops' })

for (const [width, height, inline] of [[1200, 760, true], [390, 844, true], [320, 640, false]] as const) {
  test(`Ops shows its goal, tasks and queue over its box at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.goto('/g/demo-work/c/ops')
    await expect(stack(page).locator('.status-strip')).toHaveCount(3)
    await expect(strip(page, 'goal')).toContainText('3 of 20')
    await expect(strip(page, 'goal').getByRole('button', { name: 'Stop the goal' })).toBeInViewport({ ratio: 1 })
    await expect(strip(page, 'backgroundTasks')).toContainText('2 background tasks')
    // Short of room, the queue closes to a line first.
    await expect(strip(page, 'queue').getByRole('listitem')).toHaveCount(inline ? 2 : 0)

    // Names are whole; only what they're about is shortened.
    for (const key of ['goal', 'backgroundTasks']) {
      expect(await strip(page, key).locator('.status-lead').evaluate((lead) => lead.scrollWidth <= lead.clientWidth)).toBe(true)
    }
    if (width < 500) {
      await expect(strip(page, 'backgroundTasks').locator('.status-omitted')).toBeHidden()
      expect((await strip(page, 'goal').boundingBox())!.height).toBeGreaterThanOrEqual(44)
      if (inline) {
        const edit = (await strip(page, 'queue').getByRole('button', { name: 'Edit', exact: true }).first().boundingBox())!
        expect(Math.min(edit.width, edit.height)).toBeGreaterThanOrEqual(44)
      }
    }

    const status = (await stack(page).boundingBox())!
    const before = (await box(page).boundingBox())!
    expect(status.height).toBeLessThanOrEqual(height * 0.32)
    expect(before.y).toBeGreaterThanOrEqual(status.y + status.height)
    expect(before.y + before.height).toBeLessThanOrEqual(height)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)

    // A panel floats over the chat: nothing under it moves.
    const goal = strip(page, 'goal').getByRole('button', { name: /^Goal: / })
    await goal.click()
    await expect(page.getByRole('dialog')).toBeVisible()
    expect(await box(page).boundingBox()).toEqual(before)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(goal).toBeFocused()
  })
}

test('stops and continues a goal from its strip', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 760 })
  await page.goto('/g/demo-work/c/ops')
  await strip(page, 'goal').getByRole('button', { name: 'Stop the goal' }).click()
  await expect(strip(page, 'goal').getByRole('button', { name: /^Goal stopped: / })).toBeVisible()
  // The Stop held the queue, which offers Resume.
  await expect(stack(page).getByRole('button', { name: 'Resume the held messages' })).toBeVisible()
  await strip(page, 'goal').getByRole('button', { name: 'Continue the goal' }).click()
  await expect(strip(page, 'goal').getByRole('button', { name: 'Stop the goal' })).toBeVisible()
})

test('editing a queued message puts it in the box and the keyboard with it', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 760 })
  await page.goto('/g/demo-work/c/ops')
  await strip(page, 'queue').getByRole('button', { name: 'Edit', exact: true }).first().click()
  await expect(field(page)).toHaveValue('Then check the same on db-2.')
  await expect(field(page)).toBeFocused()
  await expect(strip(page, 'queue').getByRole('listitem')).toHaveCount(1)
})

test('at rest nothing stands above the box, in a chat or a room', async ({ page }) => {
  for (const path of ['c/scribe', 'r/launch']) {
    await page.goto(`/g/demo-work/${path}`)
    await expect(box(page)).toBeVisible()
    await expect(stack(page)).toHaveCount(0)
  }
})

test.describe('a phone with little height', () => {
  test.use({ viewport: { width: 320, height: 420 }, hasTouch: true })

  test('keeps one strip and the rest a tap away', async ({ page }) => {
    await page.goto('/g/demo-work/c/ops')
    await expect(stack(page).locator('.status-strip')).toHaveCount(1)
    await expect(box(page)).toBeInViewport({ ratio: 1 })
    // As chips, or in the list behind "+N".
    const more = stack(page).getByRole('button', { name: /^\d more$/ })
    const chips = stack(page).locator('.status-chip[data-status]:not([data-folded])')
    await expect(chips.first()).toBeVisible()
    const folded = (await more.count()) === 0 ? 0 : Number((await more.textContent())!.slice(1))
    expect((await chips.count()) + folded).toBe(2)
    await chips.first().tap()
    await expect(page.getByRole('dialog').locator('.ui-grabber, .status-grip')).toHaveCount(1)
  })
})
