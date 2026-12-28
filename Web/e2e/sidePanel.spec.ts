/** The side panel where the window is narrow, its edge, and where the keyboard goes as it closes. Demo mode. */
import { expect, type Page, test } from '@playwright/test'

test.use({ contextOptions: { reducedMotion: 'reduce' } })

async function open(page: Page, width: number, chat = 'tutor') {
  await page.setViewportSize({ width, height: 800 })
  await page.goto(`/g/demo-work/c/${chat}`)
  const main = page.locator('main').first()
  await expect(main.getByRole('log')).toBeVisible()
  const name = main.locator('.chat-name')
  await name.focus()
  await page.keyboard.press('Enter')
  const panel = page.locator('aside[aria-label$="Profile"]')
  await expect(panel).toBeVisible()
  const widthOf = (locator: typeof main) => locator.evaluate((element) => element.getBoundingClientRect().width)
  return { main, name, panel, edge: panel.getByRole('separator', { name: 'Resize Panel' }), backdrop: page.locator('[data-panel-backdrop]'), widthOf }
}

for (const width of [700, 760, 837]) {
  test(`at ${width}px the panel lies over the chat, and Esc or a click outside closes it`, async ({ page }) => {
    const { main, name, panel, backdrop, widthOf } = await open(page, width)
    await expect(backdrop).toBeVisible()
    await expect.poll(() => widthOf(main)).toBe(width - 88)
    await expect(main).toHaveAttribute('inert')
    await expect(panel).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(panel).toHaveCount(0)
    await expect(name).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(panel).toBeVisible()
    await backdrop.click({ position: { x: 20, y: 400 } })
    await expect(panel).toHaveCount(0)
    await expect(main).not.toHaveAttribute('inert')
    await main.getByRole('textbox').fill('Works again')
  })
}

test('from 838px the panel is beside the chat, which keeps its least width', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('usualbot.profileWidth', '480'))
  const { main, panel, backdrop, widthOf } = await open(page, 838)
  await expect(backdrop).toHaveCount(0)
  await expect.poll(() => widthOf(main)).toBe(360)
  expect(await widthOf(panel)).toBe(390)
  await expect(main).not.toHaveAttribute('inert')
  // The width you chose comes back with the room for it.
  await page.setViewportSize({ width: 1200, height: 800 })
  await expect.poll(() => widthOf(panel)).toBe(480)
})

test('the edge drags from both sides of its line, and by keyboard', async ({ page }) => {
  const { panel, edge, widthOf } = await open(page, 1200)
  for (const offset of [-3, 0, 2]) {
    const left = (await panel.boundingBox())!.x
    const before = await widthOf(panel)
    await page.mouse.move(left + offset, 400)
    await page.mouse.down()
    await page.mouse.move(left + offset - 30, 400, { steps: 3 })
    await page.mouse.up()
    await expect.poll(() => widthOf(panel)).toBe(before + 30)
  }
  await edge.focus()
  await page.keyboard.press('Home')
  await expect.poll(() => widthOf(panel)).toBe(390)
  await page.keyboard.press('ArrowLeft')
  await expect.poll(() => widthOf(panel)).toBe(406)
  await page.keyboard.press('End')
  await expect.poll(() => widthOf(panel)).toBe(480)
})

test('Close by keyboard gives focus back to the name', async ({ page }) => {
  const { name, panel } = await open(page, 1200)
  await panel.getByRole('button', { name: 'Close Profile' }).focus()
  await page.keyboard.press('Enter')
  await expect(panel).toHaveCount(0)
  await expect(name).toBeFocused()
})

test('Esc closes a menu opened from the panel, not the panel over the chat with it', async ({ page }) => {
  const { panel, edge } = await open(page, 760)
  await panel.getByRole('button', { name: 'Edit Bot' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menu')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
  await expect(panel).toBeVisible()
  // The menu gives focus back to its button, whose tip would take the next Esc: go on from the edge.
  await expect(panel.getByRole('button', { name: 'Edit Bot' })).toBeFocused()
  await edge.focus()
  await expect(page.getByRole('tooltip')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
})
