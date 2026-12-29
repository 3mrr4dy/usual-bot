/** Links in a message, in demo mode: the icon's room, the card on hover and focus, and that the demo asks no site anything. */
import { expect, type Page, test } from '@playwright/test'

const card = (page: Page) => page.getByRole('tooltip').filter({ hasText: 'docs.example.com' })

async function openAtlas(page: Page) {
  const requests: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/api/link-preview')) requests.push(request.url())
  })
  await page.routeWebSocket(/\?token=/, () => {})
  await page.goto('/g/demo-work/c/atlas')
  const link = page.getByRole('main', { name: 'Atlas' }).getByRole('link', { name: 'their limits' })
  await link.scrollIntoViewIfNeeded()
  await expect(link).toBeVisible()
  return { link, requests }
}

test.describe('with a mouse', () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  test('resting on a link shows its page beside it, on screen, and leaving hides it', async ({ page }) => {
    const { link, requests } = await openAtlas(page)
    // Finish the initial scroll and move into the visible part of a wrapped link
    // before measuring. The conversation opens at its newest message.
    await link.hover({ trial: true })
    const before = (await link.boundingBox())!
    await link.hover()
    await expect(card(page)).toContainText('Search limits · Docs')
    await expect(card(page)).toContainText('How many documents')
    const box = (await card(page).boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(1280)
    expect(await link.boundingBox()).toEqual(before)
    await page.mouse.move(5, 5)
    await expect(card(page)).toHaveCount(0)
    expect(requests).toEqual([])
  })

  test('the keyboard gets it too, and Escape hides it with the link still focused', async ({ page }) => {
    const { link } = await openAtlas(page)
    await page.keyboard.press('Shift')
    await link.focus()
    await expect(card(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(card(page)).toHaveCount(0)
    await expect(link).toBeFocused()
  })

  test('with link previews off it’s a plain link', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('usualbot.linkPreviews', '0'))
    const { link } = await openAtlas(page)
    await expect(link.locator('.link-mark')).toHaveCount(0)
    await link.hover()
    await page.waitForTimeout(900)
    await expect(card(page)).toHaveCount(0)
  })
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('a tap opens the link and shows no card', async ({ page, context }) => {
    await context.route('https://docs.example.com/**', (route) => route.fulfill({ body: 'Limits', contentType: 'text/plain' }))
    const { link } = await openAtlas(page)
    const opening = context.waitForEvent('page')
    await link.tap()
    expect((await opening).url()).toBe('https://docs.example.com/search/limits')
    await expect(card(page)).toHaveCount(0)
  })
})
