/** What the chat offers for a message the gateway never confirmed. The state is set on a demo chat; how it's reached is in tests/chat/recovery.test.ts. */
import { expect, type Page, test } from '@playwright/test'
import type { AppModel } from '../src/model/AppModel'

const words = 'احجز القطر الساعة ٩'

async function unconfirmed(page: Page) {
  await page.evaluate((text) => {
    const gateway = (window as unknown as { usualBot: AppModel }).usualBot.active
    if (!gateway?.isDemo || !gateway.visibleContactId) throw new Error('Expected an open demo conversation')
    const thread = gateway.thread(gateway.visibleContactId)
    thread.deliveries = [{ id: 'lost-1', text, isHeld: false, outbox: 'unconfirmed' }]
    thread.update()
  }, words)
}

async function check(page: Page, box: string) {
  const main = page.getByRole('main')
  const field = main.getByRole('textbox', { name: box })
  await field.fill('مسودة تانية')
  const mine = await main.getByRole('article', { name: /^You,/ }).count()
  await unconfirmed(page)
  const card = main.getByRole('region', { name: 'Message not confirmed' })
  await expect(card).toContainText(words)
  await expect(card).toContainText('It may still have arrived')
  await card.getByRole('button', { name: 'Put in Message Box' }).click()
  await expect(card).toBeHidden()
  await expect(field).toHaveValue(`${words}\n\nمسودة تانية`)
  await expect(main.getByRole('article', { name: /^You,/ })).toHaveCount(mine)
  await unconfirmed(page)
  await card.getByRole('button', { name: 'Dismiss' }).click()
  await expect(card).toBeHidden()
  await expect(field).toHaveValue(`${words}\n\nمسودة تانية`)
}

test('a Bot’s chat puts an unconfirmed message back without sending it', async ({ page }) => {
  await page.goto('/g/demo-work/c/tutor')
  await check(page, 'Message Tutor')
})

test('a session does the same on a phone', async ({ page }) => {
  await page.goto('/g/demo-work/sessions')
  await page.getByRole('complementary', { name: 'Sessions', exact: true }).getByRole('button', { name: 'New session', exact: true }).click()
  const first = page.getByRole('main').getByRole('textbox', { name: 'First message' })
  await first.fill('مرحبا')
  await first.press('Enter')
  const stop = page.getByRole('main').getByRole('button', { name: 'Stop reply' })
  await stop.click()
  await expect(stop).toBeHidden()
  await page.setViewportSize({ width: 390, height: 844 })
  await check(page, 'Write a message')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
})
