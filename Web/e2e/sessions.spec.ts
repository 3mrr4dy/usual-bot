/**
 * Sessions in demo mode: a Bot's chats in one list, named, pinned and archived in this browser, read
 * back, searched, exported, and carried into the current chat without sending. Atlas has one earlier
 * chat, about Postgres. The demo keeps labels only while the page is open.
 */
import { readFile } from 'node:fs/promises'
import { expect, type Locator, type Page, test } from '@playwright/test'

const arabicName = 'خطة البحث'

async function openAtlas(page: Page) {
  await page.goto('/g/demo-work/c/atlas')
  const main = page.getByRole('main', { name: 'Atlas' })
  await expect(main.getByRole('article').first()).toBeVisible()
  return main
}

async function openSessions(page: Page) {
  const main = await openAtlas(page)
  await main.getByRole('button', { name: 'Sessions', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Sessions', exact: true })
  await expect(earlierRow(dialog)).toBeVisible()
  return { main, dialog }
}

const earlierRow = (dialog: Locator) => dialog.getByRole('listitem').filter({ hasText: 'Postgres' })

async function choose(page: Page, dialog: Locator, item: string) {
  await dialog.getByRole('listitem').filter({ has: page.getByRole('button', { name: /^Continue… / }) }).getByRole('button', { name: /^More for / }).click()
  await page.getByRole('menuitem', { name: item, exact: true }).click()
}

async function openEarlier(page: Page) {
  const { dialog } = await openSessions(page)
  await earlierRow(dialog).locator('[data-session-open]').click()
  const reader = page.getByRole('dialog').filter({ hasText: 'Read only.' })
  await expect(reader).toBeVisible()
  return reader
}

test.describe('wide page', () => {
  test.use({ viewport: { width: 1280, height: 800 }, acceptDownloads: true })

  test('New Chat keeps the named session and starts a separate conversation', async ({ page }) => {
    await page.goto('/g/demo-work/c/tutor')
    const open = page.getByRole('button', { name: 'Sessions', exact: true })
    await open.click()
    const sessions = page.getByRole('dialog', { name: 'Sessions', exact: true })
    await sessions.getByRole('button', { name: /^More for / }).click()
    await page.getByRole('menuitem', { name: 'Rename…' }).click()
    await sessions.getByLabel('Session name').fill('مراجعة المكتبة ٥')
    await sessions.getByRole('button', { name: 'Save', exact: true }).click()
    await sessions.getByRole('button', { name: 'New Chat…' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'New Chat', exact: true }).click()
    await open.click()
    await sessions.getByRole('searchbox').fill('المكتبه 5')
    await expect(sessions.getByRole('button', { name: /^Continue… مراجعة المكتبة/ })).toBeVisible()
    await expect(sessions.locator('[aria-current=true]')).toHaveCount(0)
  })

  test('an Arabic name shows in the list and on the chat it opens', async ({ page }) => {
    const { dialog } = await openSessions(page)
    await choose(page, dialog, 'Rename…')
    const name = dialog.getByRole('textbox', { name: 'Session name' })
    await name.fill(arabicName)
    await expect(name).toHaveAttribute('dir', 'rtl')
    await dialog.getByRole('button', { name: 'Save' }).click()

    const title = dialog.getByText(arabicName, { exact: true })
    await expect(title).toHaveAttribute('dir', 'rtl')
    await dialog.getByRole('searchbox', { name: 'Search sessions' }).fill('البحث')
    await title.click()

    const reader = page.getByRole('dialog', { name: arabicName })
    await expect(reader.getByText('Read only. Atlas no longer sees this chat.')).toBeVisible()
    await reader.getByRole('button', { name: 'Done' }).click()
    await expect(dialog.getByRole('searchbox', { name: 'Search sessions' })).toHaveValue('البحث')
  })

  test('a session pins, archives and comes back', async ({ page }) => {
    const { dialog } = await openSessions(page)
    await choose(page, dialog, 'Pin')
    await expect(earlierRow(dialog).getByLabel('Pinned', { exact: true })).toBeVisible()
    await choose(page, dialog, 'Unpin')
    await expect(dialog.getByLabel('Pinned', { exact: true })).toHaveCount(0)

    await choose(page, dialog, 'Archive')
    await expect(earlierRow(dialog)).toHaveCount(0)
    const archived = dialog.getByRole('button', { name: 'Show archived, 1' })
    await archived.click()
    await expect(earlierRow(dialog)).toBeVisible()
    await choose(page, dialog, 'Restore')
    await expect(earlierRow(dialog)).toHaveCount(0)
    await dialog.getByRole('button', { name: 'Show archived, 0' }).click()
    await expect(earlierRow(dialog)).toBeVisible()
  })

  test('searching messages finds words the list doesn’t show, and opens their chat', async ({ page }) => {
    const { dialog } = await openSessions(page)
    await dialog.getByRole('searchbox', { name: 'Search sessions' }).fill('outgrow')
    await expect(dialog.getByText('No session’s name or preview matches.')).toBeVisible()
    const history = dialog.getByRole('region', { name: 'Messages in earlier chats' })
    await history.getByRole('button', { name: 'Search messages' }).click()
    await expect(history.getByRole('status')).toHaveText('Messages match in 1 chat')
    await history.getByRole('listitem').getByRole('button').click()
    await expect(page.getByRole('dialog').getByRole('article', { name: /^You, / }).filter({ hasText: 'When would we outgrow it?' })).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Find in this chat' })).toHaveValue('outgrow')
    await page.getByRole('button', { name: 'Add to Message', exact: true }).click()
    const selection = page.getByRole('dialog', { name: 'Continue in current chat' })
    await expect(selection.getByRole('textbox')).toHaveValue('> When would we outgrow it?')
  })

  test('Find steps through an earlier chat', async ({ page }) => {
    const reader = await openEarlier(page)
    const find = reader.getByRole('search', { name: 'Find in this earlier chat' })
    const box = find.getByRole('textbox', { name: 'Find in this chat' })
    await box.fill('postgres')
    await expect(find.getByRole('status')).toHaveText('1 of 2')
    await box.press('Enter')
    await expect(find.getByRole('status')).toHaveText('2 of 2')
    await expect(reader.locator('[aria-current="true"]')).toContainText('about a million pages')
    await expect(reader.locator('[aria-current="true"]')).toBeInViewport()
    await box.fill('zebra')
    await expect(find.getByRole('status')).toHaveText('No matches')
    await expect(find.getByRole('button', { name: 'Next match' })).toBeDisabled()
  })

  test('Export downloads the earlier chat as Markdown', async ({ page }) => {
    const reader = await openEarlier(page)
    const downloading = page.waitForEvent('download')
    await reader.getByRole('button', { name: 'Export', exact: true }).click()
    const download = await downloading
    expect(download.suggestedFilename()).toMatch(/^Atlas chat \d{4}-\d{2}-\d{2}\.md$/)
    const text = await readFile(await download.path(), 'utf8')
    expect(text).toMatch(/^# Chat until /)
    expect(text).toMatch(/## You · .+\n\nWhen would we outgrow it\?/)
    expect(text).toMatch(/## Atlas · .+\n\nAt 40,000 pages, \*\*Postgres full-text search\*\* is enough\./)
  })

  test('Continue adds words to the draft and sends nothing', async ({ page }) => {
    const { main, dialog } = await openSessions(page)
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    // Atlas's demo draft starts with a quote, so the box says "Reply…".
    const box = main.getByRole('textbox')
    await box.fill('My own draft.')
    // Sent ones, and any waiting in the queue.
    const sent = main.getByRole('article', { name: /^You(, |r message: )/ })
    const before = await sent.count()
    await main.getByRole('button', { name: 'Sessions', exact: true }).click()
    await dialog.getByRole('button', { name: /^Continue… / }).click()

    const sheet = page.getByRole('dialog').filter({ hasText: 'Your draft stays.' })
    const words = sheet.getByRole('textbox')
    await expect(words).toHaveValue(/When would we outgrow it\?/)
    await words.fill('Edited: we chose Postgres search.')
    await sheet.getByRole('button', { name: /^Add/ }).click()

    await expect(sheet).toHaveCount(0)
    await expect(box).toHaveValue(/^My own draft\.\s+Edited: we chose Postgres search\.\s*$/)
    await expect(sent).toHaveCount(before)
  })

  test('Go To filters the chat’s places and shows the one picked', async ({ page }) => {
    const main = await openAtlas(page)
    await main.getByRole('button', { name: 'Go To', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Go To' })
    const place = dialog.getByRole('option', { name: /^Your message: / }).first()
    const words = (await place.innerText()).replace(/^Your message:\s*/, '').trim()
    await dialog.getByRole('combobox').fill('zzzz')
    await expect(dialog.getByRole('status')).toHaveText('No matches. Try fewer or different words.')
    await dialog.getByRole('combobox').fill(words)
    await dialog.getByRole('option', { name: `Your message: ${words}` }).first().click()
    await expect(dialog).toHaveCount(0)
    await expect(main.getByRole('article', { name: /^You, / }).filter({ hasText: words }).first()).toBeInViewport()
  })
})

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('More opens Sessions and Go To, and an earlier chat reads within the screen', async ({ page }) => {
    const main = await openAtlas(page)
    await main.getByRole('button', { name: 'More', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Go To…' }).click()
    const places = page.getByRole('dialog', { name: 'Go To' })
    await expect(places.getByRole('option').first()).toBeVisible()
    await places.getByRole('button', { name: 'Close' }).click()

    await main.getByRole('button', { name: 'More', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Sessions…' }).click()
    const dialog = page.getByRole('dialog', { name: 'Sessions', exact: true })
    await earlierRow(dialog).locator('[data-session-open]').click()
    const reader = page.getByRole('dialog').filter({ hasText: 'Read only.' })
    await expect(reader.getByRole('button', { name: 'Export', exact: true })).toBeInViewport({ ratio: 1 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  })
})
