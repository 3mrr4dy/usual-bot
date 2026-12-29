/** Settings › Notifications and what a clicked notification opens, in demo mode. Nothing is sent and permission is never asked for. */
import { expect, type Page, test } from '@playwright/test'

/** A browser with notifications blocked that counts any try to ask. */
const blocked = (page: Page) =>
  page.addInitScript(() => {
    Object.defineProperty(Notification, 'permission', { configurable: true, get: () => 'denied' })
    Object.assign(window, { permissionAsks: 0 })
    Notification.requestPermission = async () => {
      ;(window as unknown as { permissionAsks: number }).permissionAsks++
      return 'denied'
    }
  })

/** What the service worker tells an open page. */
const fromWorker = (page: Page, message: Record<string, unknown>) =>
  page.evaluate((data) => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data })), message)

for (const [name, viewport, colorScheme] of [
  ['wide and light', { width: 1200, height: 800 }, 'light'],
  ['phone and dark', { width: 390, height: 844 }, 'dark']
] as const) {
  test.describe(name, () => {
    test.use({ viewport, colorScheme })

    test('says what’s blocked and what helps, without asking for permission', async ({ page }) => {
      await blocked(page)
      await page.goto('/settings/notifications')
      await expect(page.getByRole('alert').filter({ hasText: 'Notifications are blocked for this site' })).toBeVisible()
      // The demo can't push, and says so in place of a test that only looks sent.
      await expect(page.getByRole('button', { name: 'Send Test' })).toBeDisabled()
      await expect(page.getByText('The demo has no gateway to send a test from.')).toBeVisible()
      const help = page.getByText('Not getting them?')
      const reason = page.getByText('the browser itself has to be running')
      await expect(reason).toBeHidden()
      await help.click()
      await expect(reason).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
      expect(await page.evaluate(() => (window as unknown as { permissionAsks: number }).permissionAsks)).toBe(0)
    })
  })
}

test('a clicked notification opens its Bot, or its Session', async ({ page }) => {
  await page.goto('/g/demo-work/c/tutor')
  await expect(page.getByRole('main', { name: 'Tutor' })).toBeVisible()
  await fromWorker(page, { type: 'usualbot:open', gateway: 'demo-work', chat: 'forge' })
  await expect(page).toHaveURL(/\/g\/demo-work\/c\/forge$/)
  await fromWorker(page, { type: 'usualbot:open', gateway: 'demo-work', chat: 'session:some-session' })
  await expect(page).toHaveURL(/\/g\/demo-work\/sessions\/some-session/)
})
