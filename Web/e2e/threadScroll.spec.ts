/**
 * How a conversation scrolls in demo mode: it glides along with a reply while you're at the end,
 * keeps your place while you read further up, and offers the way back.
 */
import { expect, type Page, test } from '@playwright/test'

const tutor = '/g/demo-work/c/tutor'
const main = (page: Page) => page.getByRole('main', { name: 'Tutor' })
const log = (page: Page) => main(page).getByRole('log')
/** The plain way back, or the pill that counts messages. */
const wayBack = (page: Page) => main(page).getByRole('button', { name: /^Jump to latest message/ })
const top = (page: Page) => log(page).evaluate((element) => element.scrollTop)
const fromEnd = (page: Page) => log(page).evaluate((element) => element.scrollHeight - element.clientHeight - element.scrollTop)

/** The last messages alone are three; the rest of the chat comes above them. */
const wholeHistory = (page: Page) => expect.poll(() => log(page).locator('[data-row-id]').count(), { timeout: 30_000 }).toBeGreaterThan(3)

async function open(page: Page, whole = true) {
  // Someone editing the source would reload the page in the middle of a reply.
  await page.routeWebSocket(/\?token=/, () => {})
  await page.goto(tutor)
  await expect(log(page).locator('[data-row-id]').first()).toBeVisible({ timeout: 30_000 })
  // The rest of a long demo chat loads a moment later, as another copy of the transcript.
  if (whole) await wholeHistory(page)
  await expect.poll(() => fromEnd(page)).toBeLessThanOrEqual(1)
}

async function send(page: Page) {
  await main(page).getByRole('textbox').fill('Check the notes')
  await page.keyboard.press('Enter')
}

async function scrollUp(page: Page, by: number) {
  await log(page).hover()
  const before = await fromEnd(page)
  await page.mouse.wheel(0, -by)
  await expect.poll(() => fromEnd(page)).toBeCloseTo(before + by, 0)
  // Earlier messages come in above as you near them.
  await page.waitForTimeout(400)
  expect(await fromEnd(page)).toBeCloseTo(before + by, 0)
}

type Frame = { top: number; height: number; fromEnd: number }
/** Keeps where the conversation is at every frame from now on. */
const watch = (page: Page) =>
  log(page).evaluate((element) => {
    const frames: Frame[] = []
    Object.assign(window, { scrollFrames: frames })
    const look = () => {
      frames.push({ top: element.scrollTop, height: element.scrollHeight, fromEnd: element.scrollHeight - element.clientHeight - element.scrollTop })
      requestAnimationFrame(look)
    }
    look()
  })
const watched = (page: Page) => page.evaluate(() => (window as unknown as { scrollFrames: Frame[] }).scrollFrames)
const replied = (page: Page) => expect(log(page).getByText('The logs are quiet.')).toBeVisible({ timeout: 20_000 })

/** The row at the top of what's in view, and how far below that its top is. */
const firstRow = (page: Page) =>
  log(page).evaluate((element) => {
    const edge = element.getBoundingClientRect().top + (parseFloat(getComputedStyle(element).scrollPaddingTop) || 0)
    const row = [...element.querySelectorAll('[data-row-id]')].find((one) => one.getBoundingClientRect().bottom > edge)!
    const box = row.getBoundingClientRect()
    return { id: row.getAttribute('data-row-id'), part: (box.top - edge) / (box.top < edge ? box.height : 1) }
  })

test.use({ viewport: { width: 1200, height: 620 } })
test.describe.configure({ timeout: 60_000 })

test.describe('with motion', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } })

  test('glides along with a reply at the end', async ({ page }) => {
    await open(page)
    await page.waitForTimeout(600)
    await send(page)
    await watch(page)
    await replied(page)
    await expect.poll(() => fromEnd(page)).toBeLessThanOrEqual(1)
    const frames = await watched(page)
    const growths = frames.filter((frame, index) => index > 0 && frame.height > frames[index - 1].height)
    expect(growths.length).toBeGreaterThan(0)
    // Each time the column grew it came up over several frames, never in one.
    const moving = frames.filter((frame, index) => index > 0 && frame.top > frames[index - 1].top + 0.5)
    expect(moving.length).toBeGreaterThan(growths.length * 3)
    await expect(wayBack(page)).toHaveCount(0)
  })

  for (const by of [50, 200]) {
    test(`stays put ${by} px up while a reply comes in, and says so`, async ({ page }) => {
      await open(page)
      await send(page)
      await expect(log(page).getByText('Check the notes')).toBeVisible()
      await page.waitForTimeout(1000)
      await scrollUp(page, by)
      const place = await top(page)
      await watch(page)
      await replied(page)
      await page.waitForTimeout(500)
      const tops = (await watched(page)).map((frame) => frame.top)
      expect(Math.max(...tops) - place).toBeLessThanOrEqual(1)
      expect(place - Math.min(...tops)).toBeLessThanOrEqual(1)
      await expect(wayBack(page)).toHaveAccessibleName(/new message/)
      await wayBack(page).click()
      await expect.poll(() => fromEnd(page)).toBeLessThanOrEqual(1)
      await expect(wayBack(page)).toHaveCount(0)
    })
  }

  test('lets go the moment you scroll up while words are coming in', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('usualbot.streamBotReplies', '1'))
    await open(page)
    await send(page)
    await expect(log(page).getByText('I read the notes')).toBeVisible({ timeout: 20_000 })
    await log(page).hover()
    const height = await log(page).evaluate((element) => element.scrollHeight)
    // The browser can acknowledge the wheel before the scroll event on a busy
    // frame. Capture the reading position only after the upward turn has landed.
    const prior = await top(page)
    await page.mouse.wheel(0, -120)
    await expect.poll(() => top(page), { timeout: 2000, intervals: [16, 32, 50] }).toBeLessThan(prior - 90)
    const place = await firstRow(page)
    await replied(page)
    await page.waitForTimeout(500)
    expect(await log(page).evaluate((element) => element.scrollHeight)).toBeGreaterThan(height)
    const now = await firstRow(page)
    expect(now.id).toBe(place.id)
    expect(now.part).toBeCloseTo(place.part, 1)
    expect(await fromEnd(page)).toBeGreaterThan(100)
    await expect(wayBack(page)).toBeVisible()
  })

  test('says something is new below before the reply is done', async ({ page }) => {
    await open(page)
    await scrollUp(page, 300)
    await expect(wayBack(page)).not.toHaveAccessibleDescription('New activity below')
    // A Bot's turn that you didn't start, as a routine's: sending would take you to the end.
    await page.evaluate(() => {
      const app = (window as unknown as { usualBot: { active: { thread(id: string): { state: { beginTurn(): void }; update(): void; playDemoReply(): void } } } }).usualBot
      const thread = app.active.thread('tutor')
      thread.state.beginTurn()
      thread.update()
      thread.playDemoReply()
    })
    await expect(wayBack(page)).toHaveAccessibleDescription('New activity below')
  })

  test('opens at the end and stays there, also after switching', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 620 })
    await open(page)
    await page.getByRole('complementary', { name: 'Chats' }).getByRole('button', { name: /^Atlas\b/ }).first().click()
    await expect(page.getByRole('main', { name: 'Atlas' })).toBeVisible()
    await page.goBack()
    await expect(log(page).locator('[data-row-id]').first()).toBeVisible()
    await watch(page)
    await page.waitForTimeout(1500)
    expect(Math.max(...(await watched(page)).map((frame) => frame.fromEnd))).toBeLessThanOrEqual(1)
  })
})

test.describe('with reduced motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } })

  test('follows a reply and goes back at once', async ({ page }) => {
    await open(page)
    await page.waitForTimeout(600)
    await send(page)
    await watch(page)
    await replied(page)
    const frames = await watched(page)
    // Never on the way: behind for at most the frame after it grew.
    const behind = frames.filter((frame, index) => index > 1 && frame.fromEnd > 1.5 && frames[index - 1].fromEnd > 1.5 && frames[index - 2].fromEnd > 1.5)
    expect(behind).toEqual([])
    await scrollUp(page, 300)
    await watch(page)
    await wayBack(page).click()
    await expect.poll(() => fromEnd(page)).toBeLessThanOrEqual(1)
    const between = (await watched(page)).filter((frame) => frame.fromEnd > 1.5 && frame.fromEnd < 295)
    expect(between).toEqual([])
  })
})

test('stays where you scrolled to as the chat’s history loads above', async ({ page }) => {
  let load = () => {}
  const held = new Promise<void>((resolve) => (load = resolve))
  await page.route(/demo\/chats\/tutor\.json/, async (route) => {
    await held
    await route.continue()
  })
  // The three preview messages need enough scroll range before the full history is released.
  await page.setViewportSize({ width: 1200, height: 330 })
  await open(page, false)
  await expect.poll(() => top(page)).toBeGreaterThan(100)
  await scrollUp(page, 100)
  const before = await fromEnd(page)
  await watch(page)
  load()
  await wholeHistory(page)
  await page.waitForTimeout(500)
  for (const frame of await watched(page)) expect(Math.abs(frame.fromEnd - before)).toBeLessThanOrEqual(1)
})

test('keeps the row you were reading while the window narrows and widens', async ({ page }) => {
  await open(page)
  await scrollUp(page, 450)
  const before = await firstRow(page)
  await log(page).evaluate((element) => Object.assign(element, { kept: true }))
  // Under 700 px it's the phone's page, with the same conversation in it.
  for (const width of [1050, 720, 690, 390, 720, 1200]) {
    await page.setViewportSize({ width, height: 620 })
    await page.waitForTimeout(500)
    const now = await firstRow(page)
    expect(now.id, `at ${width}`).toBe(before.id)
    expect(Math.abs(now.part - before.part), `at ${width}`).toBeLessThan(before.part < 0 ? 0.03 : 2)
  }
  expect(await log(page).evaluate((element) => 'kept' in element)).toBe(true)
})

test('comes back to where you were reading in a chat, never showing one chat under another’s name', async ({ page }) => {
  await open(page)
  await scrollUp(page, 450)
  const before = await firstRow(page)
  await page.evaluate(() => {
    const pairs: string[] = []
    Object.assign(window, { pairs })
    const look = () => {
      const main = document.querySelector('main')
      pairs.push(`${main?.querySelector('.chat-name')?.textContent} ${main?.querySelector('[role="log"]')?.getAttribute('aria-label')}`)
      requestAnimationFrame(look)
    }
    look()
  })
  await page.getByRole('complementary', { name: 'Chats' }).getByRole('button', { name: /^Atlas\b/ }).first().click()
  await expect(page.getByRole('main', { name: 'Atlas' }).getByRole('log')).toBeVisible()
  await page.goBack()
  await expect(log(page)).toBeVisible()
  await page.waitForTimeout(400)
  const now = await firstRow(page)
  expect(now.id).toBe(before.id)
  expect(Math.abs(now.part - before.part)).toBeLessThan(before.part < 0 ? 0.03 : 2)
  const pairs = await page.evaluate(() => [...new Set((window as unknown as { pairs: string[] }).pairs)])
  expect(pairs.sort()).toEqual(['Atlas Conversation with Atlas', 'Tutor Conversation with Tutor'])
})

test('keeps the row you were reading as the profile opens and closes', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 620 })
  await open(page)
  await scrollUp(page, 450)
  const before = await firstRow(page)
  await main(page).getByRole('button', { name: 'Tutor', exact: true }).click()
  const close = page.getByRole('button', { name: 'Close Profile' })
  await expect(close).toBeVisible()
  await page.waitForTimeout(700)
  expect((await firstRow(page)).id).toBe(before.id)
  await close.click()
  await page.waitForTimeout(700)
  const after = await firstRow(page)
  expect(after.id).toBe(before.id)
  expect(Math.abs(after.part - before.part)).toBeLessThan(before.part < 0 ? 0.03 : 2)
})

test('stays at the end as the profile opens and closes there', async ({ page }) => {
  await open(page)
  await main(page).getByRole('button', { name: 'Tutor', exact: true }).click()
  const close = page.getByRole('button', { name: 'Close Profile' })
  await expect(close).toBeVisible()
  await expect.poll(() => fromEnd(page)).toBeLessThanOrEqual(1)
  await close.click()
  await page.waitForTimeout(700)
  expect(await fromEnd(page)).toBeLessThanOrEqual(1)
})
