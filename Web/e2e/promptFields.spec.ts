/**
 * Saved prompts with blanks, in demo mode: an Arabic one filled in once and used again, opened with
 * /prompts, and one made from a message of yours. None of it sends anything or loses the draft.
 */
import { expect, type Page, test } from '@playwright/test'

const prompt = 'افحص {{الموقع}} يوم {{التاريخ}} ثم أعد فحص {{الموقع}}'
const filled = (site: string, day: string) => `افحص ${site} يوم ${day} ثم أعد فحص ${site}`

async function openTutor(page: Page) {
  await page.goto('/g/demo-work/c/tutor')
  const main = page.getByRole('main', { name: 'Tutor' })
  const sent = main.getByRole('article', { name: /^You, / })
  await expect(sent.first()).toBeVisible()
  return { main, sent, box: main.getByRole('textbox', { name: 'Message Tutor' }), dialog: page.getByRole('dialog', { name: 'Saved Prompts' }) }
}

for (const [name, viewport] of [['wide page', { width: 1280, height: 800 }], ['phone', { width: 390, height: 844 }]] as const) {
  test(`${name}: /prompts fills in an Arabic prompt, again and again`, async ({ page }, info) => {
    await page.setViewportSize(viewport)
    const { sent, box, dialog } = await openTutor(page)
    const before = await sent.count()

    await box.fill('/prompts')
    // While its menu is open the box is a combobox, so the keys go to the page.
    await expect(page.getByRole('option', { name: /\/prompts/ })).toBeVisible()
    await page.keyboard.press('Enter')
    await dialog.getByRole('option', { name: 'New Prompt…' }).click()
    await dialog.getByRole('textbox', { name: 'Prompt', exact: true }).fill(prompt)
    await expect(dialog.getByText('Asks before inserting: الموقع, التاريخ')).toBeVisible()
    await dialog.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(dialog.getByRole('option', { name: prompt })).toBeVisible()
    await page.keyboard.press('Enter')

    const site = dialog.getByRole('textbox', { name: 'الموقع' })
    const day = dialog.getByRole('textbox', { name: 'التاريخ' })
    const insert = dialog.getByRole('button', { name: 'Insert', exact: true })
    await expect(dialog.getByRole('textbox')).toHaveCount(2)
    await expect(site).toBeFocused()
    await expect(site).toHaveCSS('direction', 'rtl')
    await page.keyboard.type('example.com')
    await page.keyboard.press('Enter')
    await expect(day).toBeFocused()
    await expect(insert).toBeDisabled()
    await page.keyboard.type('الأحد')
    const preview = dialog.getByRole('group', { name: 'Preview' })
    await expect(preview).toHaveText(filled('example.com', 'الأحد'))
    await expect(preview).toHaveCSS('direction', 'rtl')
    await expect(insert).toBeInViewport({ ratio: 1 })
    expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
    await page.screenshot({ path: info.outputPath('fields.png') })
    await page.keyboard.press('Enter')
    await expect(dialog).toHaveCount(0)
    await expect(box).toHaveValue(filled('example.com', 'الأحد'))
    await expect(box).toBeFocused()

    // The saved one keeps its blanks, and starts them empty.
    await box.fill('/prompts')
    await expect(page.getByRole('option', { name: /\/prompts/ })).toBeVisible()
    await page.keyboard.press('Enter')
    await dialog.getByRole('option', { name: prompt }).click()
    await expect(site).toHaveValue('')
    await site.fill('example.org')
    await day.fill('الاثنين')
    await insert.click()
    await expect(box).toHaveValue(filled('example.org', 'الاثنين'))
    await expect(sent).toHaveCount(before)
  })
}

test('a message of yours becomes a prompt, and the draft stays through it all', async ({ page }) => {
  const { main, sent, box, dialog } = await openTutor(page)
  const before = await sent.count()
  await box.fill('مسودة لم تكتمل')

  await sent.first().hover()
  await sent.first().getByRole('button', { name: 'More', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Save as Prompt…' }).click()
  const editor = page.getByRole('dialog', { name: 'Save as Prompt' })
  const text = editor.getByRole('textbox', { name: 'Prompt', exact: true })
  await expect(text).not.toHaveValue('')
  await expect(sent.first()).toContainText((await text.inputValue()).split('\n')[0])
  await text.fill(prompt)
  await editor.getByRole('textbox', { name: 'Name (optional)' }).fill('فحص الموقع')
  await editor.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(editor).toHaveCount(0)
  await expect(box).toHaveValue('مسودة لم تكتمل')

  // With words after it, /prompts goes and they stay.
  await box.fill('/prompts مسودة لم تكتمل')
  await box.press('Enter')
  await dialog.getByRole('option', { name: 'فحص الموقع' }).click()
  await page.keyboard.press('Escape')
  await expect(dialog.getByRole('option', { name: 'فحص الموقع' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(main.getByRole('textbox')).toHaveValue('مسودة لم تكتمل')
  await expect(sent).toHaveCount(before)
})
