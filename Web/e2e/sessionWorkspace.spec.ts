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
    composer: main.getByRole('textbox')
  }
}

async function openSession(page: Page) {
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
  await ui.create.click()
  await expect(page).toHaveURL(url => sessionPath.test(url.pathname))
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
  const { main, composer, create, sidebar, bots, chats } = await openSession(page)
  await expect(main).not.toContainText(botNames)
  await expect(composer).not.toHaveAccessibleName(botNames)
  const first = page.url()
  await renameSession(page, 'Travel plans')
  await composer.fill('Check train times')

  await create.click()
  await expect(page).toHaveURL(url => sessionPath.test(url.pathname) && url.pathname !== new URL(first).pathname)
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
  const { composer, title, main, sidebar, bots, sessions } = await openSession(page)
  const text = 'راجع مواعيد التجديد في يناير'
  await expect(composer).toHaveAccessibleName('Write a message')
  await composer.fill(text)
  await expect(composer).toHaveAttribute('dir', 'rtl')
  await composer.press('Enter')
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
    const { chats, sessions, create, main, title, composer, bots } = workspace(page)
    await page.goto('/g/demo-work')
    await expect(chats).toBeVisible()
    await sessions.tap()
    await expect(create).toBeInViewport({ ratio: 1 })
    await create.tap()
    await expect(page).toHaveURL(url => sessionPath.test(url.pathname))
    const back = main.getByRole('button', { name: 'Back to sessions' })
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
