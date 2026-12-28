/**
 * Saved prompts from the message box's + menu, in demo mode: one goes in at the cursor without
 * replacing what's typed or sending it, in a chat and in a room, on a wide page and a phone.
 */
import { expect, type Page, test } from '@playwright/test'

const prompt = 'List the risks first.'

async function openPrompts(page: Page) {
  await page.getByRole('main').getByRole('button', { name: 'Attach' }).click()
  await page.getByRole('menuitem', { name: 'Saved Prompts…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Saved Prompts' })
  await expect(dialog).toBeVisible()
  return dialog
}

/** Saves the prompt and leaves the list open on it. */
async function savePrompt(page: Page) {
  const dialog = await openPrompts(page)
  await dialog.getByRole('option', { name: 'New Prompt…' }).click()
  await dialog.getByRole('textbox', { name: 'Prompt', exact: true }).fill(prompt)
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  return dialog.getByRole('option', { name: prompt })
}

test.describe('wide page', () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  test('a saved prompt goes in at the cursor and waits for you to send it', async ({ page }) => {
    await page.goto('/g/demo-work/c/tutor')
    const main = page.getByRole('main', { name: 'Tutor' })
    const box = main.getByRole('textbox', { name: 'Message Tutor' })
    const sent = main.getByRole('article', { name: /^You, / })
    await expect(sent.first()).toBeVisible()
    const before = await sent.count()
    await box.fill('Check this. Thanks')
    for (let step = 0; step < ' Thanks'.length; step++) await box.press('ArrowLeft')

    await expect(await savePrompt(page)).toBeVisible()
    await page.keyboard.press('Enter')

    await expect(box).toHaveValue(`Check this. ${prompt} Thanks`)
    await expect(box).toBeFocused()
    await page.keyboard.type(' Then')
    await expect(box).toHaveValue(`Check this. ${prompt} Then Thanks`)
    await expect(sent).toHaveCount(before)
  })

  test('closing the list leaves the draft alone', async ({ page }) => {
    await page.goto('/g/demo-work/c/tutor')
    const box = page.getByRole('main', { name: 'Tutor' }).getByRole('textbox', { name: 'Message Tutor' })
    await box.fill('Half a thought')
    const dialog = await openPrompts(page)
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(box).toHaveValue('Half a thought')
    await expect(box).toBeFocused()
  })

  test('a room takes saved prompts too', async ({ page }) => {
    await page.goto('/g/demo-work/r/launch')
    const box = page.getByRole('main', { name: 'Launch crew' }).getByRole('textbox')
    await box.fill('@forge')
    await (await savePrompt(page)).click()
    await expect(box).toHaveValue(`@forge ${prompt}`)
    await expect(box).toBeFocused()
  })
})

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('a saved prompt goes in the empty box', async ({ page }) => {
    await page.goto('/g/demo-work/c/tutor')
    const box = page.getByRole('main', { name: 'Tutor' }).getByRole('textbox', { name: 'Message Tutor' })
    await (await savePrompt(page)).click()
    await expect(box).toHaveValue(prompt)
    await expect(box).toBeFocused()
  })
})
