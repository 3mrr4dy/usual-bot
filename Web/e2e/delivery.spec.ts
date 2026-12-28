import { expect, test, type Page } from '@playwright/test'
import type { AppModel } from '../src/model/AppModel'

// Drive the demo gateway one event at a time to inspect even a short typing interval.
async function emit(page: Page, type: string, text = '') {
  await page.evaluate(({ type, text }) => {
    const app = (window as unknown as { usualBot: AppModel }).usualBot
    const gateway = app.active
    if (!gateway?.isDemo || !gateway.visibleContactId) throw new Error('Expected an open demo conversation')
    const thread = gateway.thread(gateway.visibleContactId)
    if (type === 'begin') {
      thread.state.beginTurn()
      thread.update()
      return
    }
    thread.apply(thread.demoEvent(type, { text }))
  }, { type, text })
}

const first = 'الرسالة دي بتجرب اتجاه الكتابة'
const second = ' من غير ما الحروف تتقطع.'

test('a Bot waits, types, then delivers a complete Arabic message once', async ({ page }) => {
  await page.goto('/g/demo-work/c/tutor')
  const main = page.getByRole('main', { name: 'Tutor' })
  await expect(main.getByRole('textbox')).toBeEditable()
  await expect.poll(() => main.locator('[data-row-id]').count()).toBeGreaterThan(3)
  await emit(page, 'begin')
  await emit(page, 'thinking.delta', '(°□°) musing...')
  const row = main.locator('.working-row')
  await expect(row).toHaveAttribute('data-phase', 'waiting')
  const face = row.locator('.reply-face')
  await expect(face).toBeVisible()
  await expect(face.locator('.working-pulse')).toHaveCount(0)
  await expect(row).not.toContainText(/musing|°□°/)
  await face.evaluate(el => el.setAttribute('data-first-face', 'true'))
  await emit(page, 'message.delta', first)
  await expect(row).toHaveAttribute('data-phase', 'typing')
  await expect(row.getByText('Typing…')).toBeVisible()
  await expect(face).toHaveAttribute('data-first-face', 'true')
  await expect(main.locator('article[aria-busy=true]')).toHaveCount(0)
  await expect(main.getByRole('log')).not.toContainText(first)
  await emit(page, 'message.delta', second)
  await emit(page, 'message.complete')
  await expect(row).toHaveCount(0)
  await expect(main.getByRole('log').getByText(first + second, { exact: true })).toHaveCount(1)
})

test('a live preview can be enabled in General settings and survives navigation', async ({ page }) => {
  await page.goto('/settings/general')
  const toggle = page.getByRole('switch', { name: 'Show Bot replies as they’re written' })
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await page.goto('/g/demo-work/c/tutor')
  const main = page.getByRole('main', { name: 'Tutor' })
  await expect.poll(() => main.locator('[data-row-id]').count()).toBeGreaterThan(3)
  await emit(page, 'begin')
  await emit(page, 'message.delta', first)
  await expect(main.locator('article[aria-busy=true]')).toContainText(first)
  await expect(main.locator('.working-row')).toHaveCount(0)
  await emit(page, 'message.delta', second)
  await emit(page, 'message.complete')
  await expect(main.locator('article[aria-busy=true]')).toHaveCount(0)
  await expect(main.getByRole('log').getByText(first + second, { exact: true })).toHaveCount(1)
})
