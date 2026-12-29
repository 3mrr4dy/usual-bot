/** Activity: running, waiting, failed and upcoming work in one page, and past runs, in the demo only. */
import { expect, type Page, test } from '@playwright/test'

const activity = (page: Page) => page.getByRole('main', { name: 'Activity' })
const openFromMenu = async (page: Page, fromBot = false) => {
  const start = fromBot ? page.getByRole('complementary', { name: 'Chats' }) : page
  await start.getByRole('button', { name: 'More', exact: true }).click()
  await page.getByRole('menuitem', { name: /^Activity\b/ }).click()
}

test('opens from Bots, stops a routine, and asks before running a failed one again', async ({ page }) => {
  await page.goto('/g/demo-work/c/ops')
  await openFromMenu(page, true)
  await expect(page).toHaveURL(/\/g\/demo-work\/activity$/)
  const main = activity(page)
  await expect(main.getByRole('heading', { name: /^Waiting on you/ })).toBeVisible()

  const stop = main.getByRole('button', { name: 'Stop Watch the deploy queue' })
  await stop.click()
  await expect(stop).toHaveCount(0)

  // It may have done part of its work, so it asks; Cancel runs nothing.
  const again = main.getByRole('button', { name: 'Run Verify last night’s backups again' })
  await again.click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click()
  await expect(again).toBeVisible()
  await again.click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Run Again' }).click()
  await expect(main.getByRole('button', { name: 'Stop Verify last night’s backups' })).toBeVisible()
  await expect(again).toHaveCount(0)
})

test('a routine opens in the address, and Back closes it', async ({ page }) => {
  await page.goto('/g/demo-work/activity')
  await activity(page).getByRole('button', { name: /^Verify last night’s backups/ }).first().click()
  await expect(page).toHaveURL(/activity\?bot=ops&routine=backups$/)
  await expect(page.getByRole('dialog', { name: 'Verify last night’s backups' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('dialog', { name: 'Verify last night’s backups' })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page).toHaveURL(/\/activity$/)
})

test('History lists past runs and opens one', async ({ page }) => {
  await page.goto('/g/demo-work/activity')
  await activity(page).getByRole('radio', { name: 'History' }).click()
  await expect(page).toHaveURL(/\/activity\/history$/)
  await activity(page).getByRole('button', { name: /Morning health check/ }).first().click()
  const sheet = page.getByRole('dialog', { name: 'Morning health check' })
  await expect(sheet.getByText('All three servers are healthy.')).toBeVisible()
  await sheet.getByRole('button', { name: 'Back to Morning health check' }).click()
  await expect(sheet.getByRole('button', { name: 'Run Now' })).toBeVisible()
  await sheet.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page).toHaveURL(/\/activity\/history$/)
})

test('opens from Sessions and goes back there', async ({ page }) => {
  await page.goto('/g/demo-work/sessions')
  await openFromMenu(page)
  await expect(activity(page)).toBeVisible()
  await activity(page).getByRole('button', { name: 'Sessions', exact: true }).click()
  await expect(page).toHaveURL(/\/g\/demo-work\/sessions/)
})

for (const width of [390, 320]) {
  test(`fits a phone at ${width} px and goes back to the list`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 })
    await page.goto('/g/demo-work')
    await openFromMenu(page)
    await expect(activity(page).getByRole('heading', { name: /^Running/ })).toBeVisible()
    // Polled, as the page slides in from the right. Anything still past an edge once it's in place fails, by name.
    const outside = () =>
      activity(page).evaluate((main) =>
        [main, ...main.querySelectorAll('*')].flatMap((item) => {
          const { left, right } = item.getBoundingClientRect()
          return left >= -1 && right <= window.innerWidth + 1 ? [] : [`${item.tagName} “${item.textContent?.slice(0, 40)}” ${Math.round(left)}–${Math.round(right)}`]
        })
      )
    await expect.poll(outside).toEqual([])
    await activity(page).getByRole('button', { name: 'Chats' }).click()
    await expect(page).toHaveURL(/\/g\/demo-work$/)
  })
}
