/** Branch from Here in the demo Work gateway's sessions: a new session on the same profile, with a copy you edit and send yourself. */
import { expect, type Page, test } from '@playwright/test'

const opening = 'خطة السفر إلى أسوان'
const later = 'LATER: book the hotel'

function branching(page: Page) {
  const main = page.getByRole('main')
  const sheet = page.getByRole('dialog', { name: 'Branch from here' })
  return {
    main,
    mine: main.getByRole('article', { name: /^You,/ }),
    messages: main.getByRole('article'),
    composer: main.getByRole('textbox', { name: 'Write a message' }),
    title: main.getByRole('button', { name: /^Session actions for / }),
    tabs: page.getByRole('navigation', { name: 'Session tabs' }).locator('[data-session-tab]'),
    rows: page.getByRole('complementary', { name: 'Sessions', exact: true }).locator('[data-session-row]'),
    branch: page.getByRole('menuitem', { name: 'Branch from Here…', exact: true }),
    sheet,
    preview: sheet.getByRole('textbox'),
    open: sheet.getByRole('button', { name: 'Open New Session', exact: true })
  }
}

/** A session on Ledger's profile, not the default, with two messages of yours. The scripted replies are long, so each is stopped. */
async function twoTurns(page: Page) {
  const ui = branching(page)
  await page.goto('/g/demo-work/sessions')
  await ui.main.getByRole('button', { name: /^Profile for new sessions/ }).click()
  await page.getByRole('menuitemradio', { name: 'Ledger' }).click()
  const first = ui.main.getByRole('textbox', { name: 'First message' })
  await first.fill(opening)
  await first.press('Enter')
  const stop = ui.main.getByRole('button', { name: 'Stop reply' })
  await expect(ui.mine).toHaveCount(1)
  await stop.click()
  await expect(stop).toBeHidden()
  await ui.composer.fill(later)
  await ui.composer.press('Enter')
  await expect(ui.mine).toHaveCount(2)
  await stop.click()
  await expect(stop).toBeHidden()
  await expect(ui.title).toHaveAccessibleDescription(/Ledger/)
  return ui
}

async function chooseBranch(page: Page) {
  const { mine, branch, sheet } = branching(page)
  await mine.first().hover()
  await mine.first().getByRole('button', { name: 'More', exact: true }).click()
  await branch.click()
  await expect(sheet).toBeVisible()
}

test('a branch opens in its own tab on the same profile with your edit unsent, and the original stays', async ({ page }) => {
  const ui = await twoTurns(page)
  const original = page.url()
  await ui.composer.fill('مسودة الأصل')

  await chooseBranch(page)
  await expect(ui.preview).toHaveValue(new RegExp(opening))
  await expect(ui.preview).not.toHaveValue(/LATER/)
  await expect(ui.sheet).toContainText('Ledger')
  await expect(ui.sheet).toContainText('not the session’s full history')
  const edited = 'نكمل من هنا\nبميزانية أقل'
  await ui.preview.fill(edited)
  await ui.open.click()

  await expect(ui.sheet).toBeHidden()
  await expect(page).not.toHaveURL(original)
  await expect(ui.tabs).toHaveCount(2)
  await expect(ui.rows).toHaveCount(2)
  await expect(ui.title).toHaveAccessibleName(`Session actions for ${opening} (branch)`)
  await expect(ui.title).toHaveAccessibleDescription(/Ledger/)
  await expect(ui.composer).toHaveValue(/^نكمل من هنا\nبميزانية أقل\s*$/)
  await expect(ui.composer).toBeFocused()
  await expect(ui.messages).toHaveCount(0)
  const branch = page.url()

  await ui.tabs.first().click()
  await expect(page).toHaveURL(original)
  await expect(ui.title).toHaveAccessibleName(`Session actions for ${opening}`)
  await expect(ui.composer).toHaveValue('مسودة الأصل')
  await expect(ui.mine).toHaveCount(2)
  for (const text of [opening, later]) await expect(ui.mine.filter({ hasText: text })).toHaveCount(1)

  // Still waiting for you after a look elsewhere: nothing went out on its own.
  await ui.tabs.last().click()
  await expect(page).toHaveURL(branch)
  await expect(ui.composer).toHaveValue(/^نكمل من هنا/)
  await expect(ui.messages).toHaveCount(0)
})

test('a branch keeps its session’s profile when new sessions use another', async ({ page }) => {
  const ui = await twoTurns(page)
  const original = page.url()
  const side = page.getByRole('complementary', { name: 'Sessions', exact: true })
  await side.getByRole('button', { name: /^Profile for new sessions/ }).click()
  await page.getByRole('menuitemradio', { name: 'Default' }).click()
  await chooseBranch(page)
  await ui.open.click()
  await expect(page).not.toHaveURL(original)
  await expect(ui.title).toHaveAccessibleDescription(/Ledger/)
  await expect(side.getByRole('button', { name: 'Profile for new sessions: Default' })).toBeVisible()
})

test('Cancel and Escape make no session and keep the draft', async ({ page }) => {
  const ui = await twoTurns(page)
  const original = page.url()
  await ui.composer.fill('مسودة الأصل')
  for (const leave of [() => ui.sheet.getByRole('button', { name: 'Cancel', exact: true }).click(), () => page.keyboard.press('Escape')]) {
    await chooseBranch(page)
    await ui.preview.fill('Never used')
    await leave()
    await expect(ui.sheet).toBeHidden()
    await expect(page).toHaveURL(original)
    await expect(ui.rows).toHaveCount(1)
    await expect(ui.composer).toHaveValue('مسودة الأصل')
    await expect(ui.mine).toHaveCount(2)
  }
})

test('a Bot’s messages have no Branch from Here', async ({ page }) => {
  await page.goto('/g/demo-work/c/tutor')
  const mine = page.getByRole('main', { name: 'Tutor' }).getByRole('article', { name: /^You, / }).last()
  await mine.hover()
  await mine.getByRole('button', { name: 'More', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: 'Copy', exact: true })).toBeVisible()
  await expect(branching(page).branch).toHaveCount(0)
})
