/** Independent sessions on the demo Work gateway, separate from each Bot’s chat history. */
import { expect, type Page, test } from '@playwright/test'

const sessionPath = /^\/g\/demo-work\/sessions\/[^/]+$/
const botNames = /\b(?:Ops|Atlas|Forge|Scribe|Tutor|Scout|Ledger|Courier)\b/i

function workspace(page: Page) {
  const mode = page.getByRole('group', { name: 'Conversation mode' })
  const sidebar = page.getByRole('complementary', { name: 'Sessions', exact: true })
  const main = page.getByRole('main')
  return {
    sessions: mode.getByRole('button', { name: 'Sessions', exact: true }),
    bots: mode.getByRole('button', { name: 'Bots', exact: true }),
    chats: page.getByRole('navigation', { name: 'Chat list' }),
    sidebar,
    create: sidebar.getByRole('button', { name: 'New session', exact: true }),
    main,
    title: main.getByRole('button', { name: /^Session actions for / }),
    first: main.getByRole('textbox', { name: 'First message' }),
    composer: main.getByRole('textbox')
  }
}

/** New session, then its first message: that's what makes one. Its scripted reply is stopped. */
async function startSession(page: Page, text: string) {
  const { create, main, first } = workspace(page)
  const before = page.url()
  await create.click()
  await expect(first).toHaveValue('')
  await first.fill(text)
  await first.press('Enter')
  await expect(page).toHaveURL(url => sessionPath.test(url.pathname) && url.href !== before)
  const stop = main.getByRole('button', { name: 'Stop reply' })
  await stop.click()
  await expect(stop).toBeHidden()
}

async function openSessions(page: Page) {
  const ui = workspace(page)
  await page.goto('/g/demo-work/c/ops')
  await expect(page.getByRole('main', { name: 'Ops' })).toBeVisible()
  await expect(ui.bots).toHaveAttribute('aria-pressed', 'true')
  await expect(ui.sessions).toHaveText('')
  await expect(page.locator('aside header [aria-label="Conversation mode"]')).toHaveCount(1)
  await ui.sessions.click()
  await expect(ui.create).toBeVisible()
  await expect(ui.sessions).toHaveAttribute('aria-pressed', 'true')
  await expect(ui.bots).toHaveText('')
  await expect(ui.chats).toBeHidden()
  return ui
}

async function openSession(page: Page) {
  const ui = await openSessions(page)
  await startSession(page, 'مرحبا')
  await expect(ui.composer).toBeEditable()
  return ui
}

async function renameSession(page: Page, name: string) {
  const { title, main, sidebar } = workspace(page)
  await title.press('F2')
  const field = main.getByRole('textbox', { name: 'Session name' })
  await expect(field).toBeFocused()
  await field.fill(name)
  await field.press('Enter')
  await expect(title).toHaveAccessibleName(`Session actions for ${name}`)
  await expect(sidebar.getByTitle(name, { exact: true })).toHaveAttribute('aria-current', 'true')
}

test('two session URLs keep their own drafts and Bots still opens Ops', async ({ page }) => {
  const { main, composer, sidebar, bots, chats } = await openSession(page)
  await expect(main).not.toContainText(botNames)
  await expect(composer).not.toHaveAccessibleName(botNames)
  const first = page.url()
  await renameSession(page, 'Travel plans')
  await composer.fill('Check train times')

  await startSession(page, 'مرحبا تاني')
  const second = page.url()
  await expect(composer).toHaveValue('')
  await renameSession(page, 'Shopping')
  await composer.fill('Buy coffee')

  await sidebar.getByTitle('Travel plans', { exact: true }).click()
  await expect(page).toHaveURL(first)
  await expect(composer).toHaveValue('Check train times')
  await sidebar.getByTitle('Shopping', { exact: true }).click()
  await expect(page).toHaveURL(second)
  await expect(composer).toHaveValue('Buy coffee')

  await bots.click()
  await expect(sidebar).toBeHidden()
  await expect(page).toHaveURL(/\/g\/demo-work\/c\/ops$/)
  await chats.getByRole('button', { name: /^Ops\b/ }).click()
  await expect(page).toHaveURL(/\/g\/demo-work\/c\/ops$/)
  await expect(page.getByRole('main', { name: 'Ops' }).getByRole('textbox')).toHaveValue('')
})

test('an Arabic first message titles the session, survives mode switching and uses a neutral chat', async ({ page }) => {
  const { create, first, composer, title, main, sidebar, bots, sessions } = await openSessions(page)
  const text = 'راجع مواعيد التجديد في يناير'
  await create.click()
  await expect(first).toBeFocused()
  await first.fill(text)
  await expect(first).toHaveAttribute('dir', 'rtl')
  await first.press('Enter')
  await expect(composer).toHaveAccessibleName('Write a message')
  await expect(title).toHaveAccessibleName('Session actions for ' + text)
  await expect(sidebar.getByTitle(text)).toBeVisible()
  await expect(main.locator('.bot-chat')).toHaveCount(0)
  await expect(main.getByRole('log').getByText(text, { exact: true })).toBeVisible()
  const chat = page.url()
  await bots.click()
  await expect(page.getByRole('main', { name: 'Ops' })).toBeVisible()
  await sessions.click()
  await expect(page).toHaveURL(chat)
  await expect(title).toHaveAccessibleName('Session actions for ' + text)
})

test('the start page keeps an unsent draft across modes and sends once on Enter', async ({ page }) => {
  const { bots, sessions, title, main } = workspace(page)
  await page.goto('/g/demo-work/c/ops')
  await sessions.click()
  const first = main.getByRole('textbox', { name: 'First message' })
  await first.fill('راجع خطة يناير')
  await first.press('Shift+Enter')
  await first.pressSequentially('2027')
  await bots.click()
  await sessions.click()
  await expect(first).toHaveValue('راجع خطة يناير\n2027')
  await expect(first).toHaveAttribute('dir', 'rtl')
  await first.press('Enter')
  await expect(title).toHaveAccessibleName('Session actions for راجع خطة يناير')
  await expect(main.getByRole('article', { name: /^You,/ })).toHaveCount(1)
})

test('New session makes nothing until its first message, however often it is pressed', async ({ page }) => {
  const { create, first, sidebar, main } = await openSessions(page)
  const rows = sidebar.locator('[data-session-row]')
  const strip = page.getByRole('navigation', { name: 'Session tabs' })
  const send = main.getByRole('button', { name: 'Send first message' })
  for (let press = 0; press < 4; press++) await create.click()
  await expect(first).toBeFocused()
  await expect(send).toHaveAttribute('aria-disabled', 'true')
  await first.fill('   ')
  await first.press('Enter')
  await expect(rows).toHaveCount(0)
  await expect(strip).toHaveCount(0)

  // A whitespace-only Enter does not submit or discard the unfinished draft.
  await expect(first).toHaveValue('   ')
  await first.clear()
  await startSession(page, 'خطة يناير')
  await expect(rows).toHaveCount(1)
  for (let press = 0; press < 3; press++) await create.click()
  await expect(strip.locator('[data-session-tab]')).toHaveText(['خطة يناير', 'New tab'])
  await first.fill('لسه بفكر')
  await rows.click()
  await expect(first).toHaveCount(0)
  await page.goBack()
  await expect(first).toHaveValue('لسه بفكر')
  await expect(rows).toHaveCount(1)
})

test('pinning and archiving move the named session between sidebar sections', async ({ page }) => {
  const { sidebar, title } = await openSession(page)
  const name = 'Reading list'
  await renameSession(page, name)
  await title.click()
  await page.getByRole('menuitem', { name: 'Pin', exact: true }).click()
  const pinned = sidebar.locator('section').filter({ has: page.getByRole('heading', { name: 'Pinned', exact: true }) })
  await expect(pinned.getByTitle(name)).toBeVisible()

  await title.click()
  await page.getByRole('menuitem', { name: 'Archive', exact: true }).click()
  await expect(sidebar.locator('summary')).toContainText('Archived')
  await sidebar.getByRole('textbox', { name: 'Search sessions' }).fill(name)
  await expect(sidebar.locator('details').getByTitle(name)).toBeVisible()
  await expect(pinned.getByTitle(name)).toHaveCount(0)
})

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('the session controls fit and Back returns to the session list', async ({ page }) => {
    const { chats, sessions, create, first, main, title, composer, bots, sidebar } = workspace(page)
    await page.goto('/g/demo-work')
    await expect(chats).toBeVisible()
    await sessions.tap()
    await expect(create).toBeInViewport({ ratio: 1 })
    const back = main.getByRole('button', { name: 'Back to sessions' })
    // The new session page is over the list, and leaving it makes nothing and keeps the words.
    await create.tap()
    await first.fill('مسودة')
    await expect(first).toBeInViewport({ ratio: 1 })
    await expect(page).toHaveURL(/\/g\/demo-work\/sessions$/)
    await back.tap()
    await expect(first).toHaveCount(0)
    await expect(sidebar.locator('[data-session-row]')).toHaveCount(0)
    await create.tap()
    await expect(first).toHaveValue('مسودة')
    await main.getByRole('button', { name: 'Send first message' }).tap()
    await expect(page).toHaveURL(url => sessionPath.test(url.pathname))
    await expect(composer).toBeEditable()
    for (const control of [back, title, composer]) await expect(control).toBeInViewport({ ratio: 1 })
    await back.tap()
    await expect(create).toBeInViewport({ ratio: 1 })
    await expect(back).not.toBeInViewport()
    await bots.tap()
    await expect(chats.getByRole('button', { name: /^Ops\b/ })).toBeInViewport()
  })
})

test('a profile switch isolates unsent Arabic first messages and carries the chosen profile into the chat', async ({ page }) => {
  await page.goto('/g/demo-work/sessions')
  const { main, title, composer, bots, sessions } = workspace(page)
  const first = main.getByRole('textbox', { name: 'First message' })
  await first.fill('مسودة شخصية')
  const picker = main.getByRole('button', { name: /^Profile for new sessions/ })
  await picker.click()
  await page.getByRole('menuitemradio', { name: 'Ledger' }).click()
  await expect(first).toHaveValue('')
  await first.fill('راجع التجديدات')
  await picker.click()
  await page.getByRole('menuitemradio', { name: 'Default' }).click()
  await expect(first).toHaveValue('مسودة شخصية')
  await picker.click()
  await page.getByRole('menuitemradio', { name: 'Ledger' }).click()
  await expect(first).toHaveValue('راجع التجديدات')
  await first.press('Enter')
  await expect(title).toHaveAccessibleDescription(/Ledger/)
  const url = page.url()
  await composer.fill('تكملة')
  await bots.click()
  await sessions.click()
  await expect(page).toHaveURL(url)
  await expect(composer).toHaveValue('تكملة')
  await title.click()
  await page.getByRole('menuitem', { name: 'Tools and profile' }).click()
  const tools = page.getByRole('dialog', { name: 'Tools and profile' })
  await expect(tools).toContainText('Ledger')
  await expect(tools).toContainText('Demo chats')
  await tools.getByRole('button', { name: 'Done' }).click()
  await expect(composer).toHaveValue('تكملة')
})
