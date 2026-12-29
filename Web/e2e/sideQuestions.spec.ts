import { expect, test } from '@playwright/test'
import type { AppModel } from '../src/model/AppModel'

for (const width of [1100, 390, 320]) {
  test(`side answers share one button inside the composer at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 720 })
    await page.goto('/g/demo-work/c/atlas')
    const box = page.getByRole('main').locator('.composer-box')
    const trigger = box.locator('[data-side-questions]')
    const menu = page.getByRole('dialog', { name: 'Side questions' })
    const dismiss = menu.getByRole('button', { name: 'Dismiss the side question' })
    const text = box.locator('textarea')
    await expect(trigger).toBeInViewport({ ratio: 1 })
    await expect(page.locator('[data-status^="sideQuestion"]')).toHaveCount(0)
    await expect(page.getByText('How many pages does docs search hold today?', { exact: true })).toHaveCount(0)
    const before = await box.boundingBox()
    const draft = await text.inputValue()
    await trigger.click()
    await expect(menu).toContainText('40,000 pages')
    await expect(dismiss).toBeInViewport({ ratio: 1 })
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
    await expect(trigger).toBeFocused()
    await expect(text).toHaveValue(draft)
    expect((await box.boundingBox())!.y).toBe(before!.y)
    await trigger.click()
    await dismiss.click()
    await expect(trigger).toHaveCount(0)
    await expect(menu).toHaveCount(0)
    await expect(text).toHaveValue(draft)
  })
}

test('mixed states, RTL and switching chats leave the side questions with their owner', async ({ page }) => {
  await page.goto('/g/demo-work/c/atlas')
  const trigger = page.locator('[data-side-questions]')
  await expect(trigger).toBeVisible()
  await page.evaluate(() => {
    const gateway = (window as unknown as { usualBot: AppModel }).usualBot.active
    if (!gateway?.isDemo || !gateway.visibleContactId) throw Error('Expected demo chat')
    const chat = gateway.thread(gateway.visibleContactId)
    chat.sideQuestions = [
      ...chat.sideQuestions,
      { id: 'waiting', question: 'هل الموقع متاح؟', answer: { kind: 'waiting' } },
      { id: 'failed', question: 'ما هي النتيجة؟', answer: { kind: 'failed', reason: 'تعذر إكمال الطلب' } }
    ]
    chat.update()
  })
  await expect(trigger).toHaveAccessibleName('Side questions (3)')
  await trigger.click()
  const panel = page.getByRole('dialog', { name: 'Side questions' })
  await expect(panel.getByText('هل الموقع متاح؟')).toHaveCSS('direction', 'rtl')
  await expect(panel.getByText('تعذر إكمال الطلب')).toBeVisible()
  await page.keyboard.press('Escape')
  const chats = page.getByRole('complementary', { name: 'Chats' })
  await chats.getByRole('button', { name: /^Ops\b/ }).first().click()
  await expect(trigger).toHaveCount(0)
  await chats.getByRole('button', { name: /^Atlas\b/ }).first().click()
  await expect(trigger).toHaveAccessibleName('Side questions (3)')
})
