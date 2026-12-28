/**
 * What the shell's motion must leave behind in demo mode: with reduced motion, chats, the side panel
 * and the rail change at once and keep your draft and focus; on a phone, a finger drags a chat back.
 */
import { expect, type Locator, type Page, test } from '@playwright/test'

const sidebar = (page: Page) => page.getByRole('complementary', { name: 'Chats' })
const chat = (page: Page, name: string) => page.getByRole('main', { name })
/** By its place: its name says what Send does, and Ops is in the middle of a reply. */
const composer = (page: Page, name: string) => chat(page, name).getByRole('textbox')
const chatRow = (scope: Locator, name: string) => scope.getByRole('button', { name: new RegExp(`^${name}\\b`) }).first()

async function expectNoOverflow(page: Page) {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth))
    .toBeLessThanOrEqual(0)
}

/** The element's and its contents' animations that move or resize something, such as a slide or a width transition. */
const layoutMotion = (locator: Locator) =>
  locator.evaluate((element) =>
    element
      .getAnimations({ subtree: true })
      .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
      .flatMap((animation) => (animation.effect as KeyframeEffect).getKeyframes())
      .filter((frame) => 'transform' in frame || 'width' in frame).length
  )

test.describe('wide page with reduced motion', () => {
  test.use({ viewport: { width: 1440, height: 900 }, contextOptions: { reducedMotion: 'reduce' } })

  test('switches chats and keeps each one’s draft', async ({ page }) => {
    await page.goto('/g/demo-work/c/ops')
    await composer(page, 'Ops').fill('Ops draft')
    await chatRow(sidebar(page), 'Atlas').click()
    await expect(chat(page, 'Atlas')).toBeVisible()
    await expect(chat(page, 'Ops')).toHaveCount(0)
    await expect(chatRow(sidebar(page), 'Atlas')).toHaveAttribute('aria-current', 'page')
    await expect(chatRow(sidebar(page), 'Ops')).not.toHaveAttribute('aria-current', 'page')
    await expect(composer(page, 'Atlas')).toHaveValue('')
    await expectNoOverflow(page)

    await chatRow(sidebar(page), 'Ops').click()
    await expect(composer(page, 'Ops')).toHaveValue('Ops draft')
    await expectNoOverflow(page)
  })

  test('opens and closes the side panel, giving the chat its room back', async ({ page }) => {
    await page.goto('/g/demo-work/c/ops')
    await composer(page, 'Ops').fill('Still here')
    const main = chat(page, 'Ops')
    const widthOf = () => main.evaluate((element) => element.getBoundingClientRect().width)
    const whole = await widthOf()
    // By its label, so one left in the page but hidden from the accessibility tree still counts.
    const panel = page.locator('aside[aria-label="Ops’s Profile"]')

    // Twice: a panel closed must open again.
    for (let round = 0; round < 2; round++) {
      await main.getByRole('button', { name: 'Ops', exact: true }).click()
      await expect(page).toHaveURL(/\/c\/ops\/profile$/)
      await expect(panel).toBeVisible()
      expect(await panel.evaluate((element) => getComputedStyle(element).transform)).toBe('none')
      const box = (await panel.boundingBox())!
      const beside = (await main.boundingBox())!
      expect(box.x + box.width).toBeCloseTo(page.viewportSize()!.width, 0)
      expect(beside.x + beside.width).toBeCloseTo(box.x, 0)
      await expect(composer(page, 'Ops')).toHaveValue('Still here')
      await expectNoOverflow(page)

      await panel.getByRole('button', { name: 'Close Profile' }).click()
      await expect(page).toHaveURL(/\/c\/ops$/)
      await expect(panel).toHaveCount(0)
      await expect.poll(widthOf).toBeCloseTo(whole, 0)
      await expect(composer(page, 'Ops')).toHaveValue('Still here')
      await expectNoOverflow(page)
    }

    // The chat takes the pointer and the keys again.
    await composer(page, 'Ops').click()
    await page.keyboard.press('End')
    await page.keyboard.type(' too')
    await expect(composer(page, 'Ops')).toHaveValue('Still here too')
  })

  test('folds the sidebar to the rail and back, keeping focus and the draft', async ({ page }) => {
    await page.goto('/g/demo-work/c/ops')
    const box = composer(page, 'Ops')
    await box.fill('Half a thought')
    const widthOf = () => sidebar(page).evaluate((element) => element.getBoundingClientRect().width)
    const listWidth = await widthOf()

    // The two buttons are one control in two places, so focus goes from one to the other.
    await page.getByRole('button', { name: 'Collapse Sidebar' }).click()
    const expand = page.getByRole('button', { name: 'Expand Sidebar' })
    await expect(expand).toBeFocused()
    expect(await layoutMotion(sidebar(page))).toBe(0)
    expect(await widthOf()).toBeLessThan(listWidth)
    await expect(chatRow(sidebar(page), 'Ops')).toHaveAttribute('aria-current', 'page')
    await expect(box).toHaveValue('Half a thought')
    await expectNoOverflow(page)

    await page.keyboard.press('Enter')
    await expect(page.getByRole('button', { name: 'Collapse Sidebar' })).toBeFocused()
    expect(await widthOf()).toBeCloseTo(listWidth, 0)
    await expectNoOverflow(page)

    // By its shortcut, typing goes on where it was.
    const shortcut = process.platform === 'darwin' ? 'Control+Meta+s' : 'Control+Alt+s'
    await box.focus()
    await page.keyboard.press('End')
    await page.keyboard.press(shortcut)
    await expect(expand).toBeVisible()
    await expect(box).toBeFocused()
    await page.keyboard.type(', finished')
    await page.keyboard.press(shortcut)
    await expect(expand).toHaveCount(0)
    await expect(box).toBeFocused()
    await expect(box).toHaveValue('Half a thought, finished')
  })
})

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, contextOptions: { reducedMotion: 'no-preference' } })

  /** A real finger on the page's leading edge: Playwright's own touchscreen only taps. */
  async function finger(page: Page) {
    const cdp = await page.context().newCDPSession(page)
    const { width, height } = page.viewportSize()!
    const y = height / 2
    const move = (part: number) => cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: width * part, y }] })
    return {
      down: () => cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 4, y }] }),
      async moveThrough(...parts: number[]) {
        for (const part of parts) await move(part)
      },
      up: () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    }
  }

  test('drags a chat back to the list, or lets it settle where it was', async ({ page }) => {
    await page.goto('/g/demo-work')
    const list = page.getByRole('navigation', { name: 'Chat list' })
    await chatRow(list, 'Ops').click()
    await expect(page).toHaveURL(/\/c\/ops$/)
    // By label: a page sliding away is still there, hidden from the accessibility tree.
    const main = page.locator('main[aria-label="Ops"]')
    const left = () => main.evaluate((element) => element.getBoundingClientRect().left)
    await expect.poll(left).toBe(0)
    await composer(page, 'Ops').fill('Kept on the phone')
    await expectNoOverflow(page)

    // Pulled out, then pushed back: the chat stays, and works.
    const touch = await finger(page)
    await touch.down()
    await touch.moveThrough(0.2, 0.4, 0.6)
    await expect.poll(left).toBeGreaterThan(0)
    await expect(page.locator('nav[aria-label="Chat list"]')).toBeVisible()
    await expectNoOverflow(page)
    await touch.moveThrough(0.4, 0.2, 0.1)
    await touch.up()
    await expect.poll(left).toBe(0)
    await expect(page).toHaveURL(/\/c\/ops$/)
    await expect(composer(page, 'Ops')).toHaveValue('Kept on the phone')

    // Pulled past halfway and let go: the list, live again, with nothing left over it.
    await touch.down()
    await touch.moveThrough(0.2, 0.4, 0.6, 0.8)
    await touch.up()
    await expect(page).toHaveURL(/\/g\/demo-work$/)
    await expect(list).toBeVisible()
    await expect(main).toHaveCount(0)
    await expectNoOverflow(page)

    await chatRow(list, 'Ops').click()
    await expect(composer(page, 'Ops')).toHaveValue('Kept on the phone')
    await expect.poll(left).toBe(0)
    await page.getByRole('button', { name: 'Chats' }).click()
    await expect(list).toBeVisible()
    await expect(main).toHaveCount(0)
  })
})
