/**
 * What a finished turn did: one line before a session's answer, a small mark beside a Bot's reply. In the demo only, with a turn
 * played into an open conversation as if it had taken 2 minutes and 14 seconds.
 */
import { expect, type Locator, type Page, test } from '@playwright/test'
import type { AppModel } from '../src/model/AppModel'

const between = 'لقيت الصفحة، وهراجع المحتوى دلوقتي.'
const answer = 'المحتوى سليم.\n\nفيه خطوة واحدة ما اشتغلتش، والباقي تمام.'

type Step = [seconds: number, type: string, payload?: Record<string, unknown>]
const tool = (at: number, name: string, failed = false): Step[] => [
  [at, 'tool.start', { tool_id: `work-${at}`, name, context: '/private/notes.md' }],
  [at + 1, 'tool.complete', { tool_id: `work-${at}`, ...(failed ? { result: { output: 'failed', exit_code: 1 } } : {}) }]
]
const work: Step[] = [[0, 'message.start'], ...tool(2, 'skill_view'), ...tool(5, 'mcp__harbor__search_site_catalog'), [20, 'message.interim', { text: between }], ...tool(30, 'terminal', true)]
const ending: Step[] = [[130, 'message.delta', { text: answer }], [134, 'message.complete']]

async function play(page: Page, steps: Step[]) {
  await page.evaluate((steps) => {
    const gateway = (window as unknown as { usualBot: AppModel }).usualBot.active
    if (!gateway?.isDemo || !gateway.visibleContactId) throw new Error('Expected an open demo conversation')
    const thread = gateway.thread(gateway.visibleContactId)
    const start = Date.now() - 134_000
    for (const [seconds, type, payload = {}] of steps) {
      if (type === 'message.start') thread.state.beginTurn()
      thread.state.apply(thread.demoEvent(type, payload), start + seconds * 1000)
    }
    thread.update()
  }, steps)
}

async function openSession(page: Page) {
  await page.goto('/g/demo-work/c/ops')
  await page.getByRole('group', { name: 'Conversation mode' }).getByRole('button', { name: 'Sessions', exact: true }).click()
  await page.getByRole('complementary', { name: 'Sessions', exact: true }).getByRole('button', { name: 'New session', exact: true }).click()
  const main = page.getByRole('main')
  const first = main.getByRole('textbox', { name: 'First message' })
  await first.fill('راجع الصفحة')
  await first.press('Enter')
  const stop = main.getByRole('button', { name: 'Stop reply' })
  await stop.click()
  await expect(stop).toBeHidden()
}

async function openBot(page: Page) {
  await page.goto('/g/demo-work/c/tutor')
  await expect(page.getByRole('main', { name: 'Tutor' }).getByRole('log')).toBeVisible()
}

const turn = (page: Page) => {
  const main = page.getByRole('main')
  const work = main.locator('[data-turn-work]').last()
  return {
    work,
    line: work.getByRole('button').first(),
    inside: work.getByRole('group', { name: 'Work before the answer' }),
    answer: main.getByRole('article').filter({ hasText: 'المحتوى سليم.' }),
    between: main.getByText(between)
  }
}

const boxOf = async (part: Locator) => (await part.boundingBox())!

async function expectAbove(upper: Locator, lower: Locator) {
  const [a, b] = [await boxOf(upper), await boxOf(lower)]
  expect(a.y + a.height).toBeLessThanOrEqual(b.y + 0.5)
}

for (const width of [1280, 720]) {
  test(`a session at ${width} px: a finished turn is one line, then its answer`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize({ width: 1280, height: 800 })
    await openSession(page)
    await page.setViewportSize({ width, height: 800 })
    await play(page, work)
    // While it runs, what it says shows as it comes.
    const { line, inside, answer, between } = turn(page)
    await expect(between).toBeVisible()

    await play(page, ending)
    await expect(answer).toBeVisible()
    await expect(line).toHaveAccessibleName('Worked for 2 minutes, 14 seconds, 1 call didn’t work')
    await expect(line).toHaveText('Worked for 2m 14s· 1 call didn’t work')
    await expect(between).toHaveCount(0)
    await expectAbove(line, answer)

    // Hovering the answer shows its actions, clear of the line.
    const actions = answer.locator('.message-actions')
    await answer.locator('[data-message-words]').hover()
    await expect(actions).toHaveCSS('opacity', '1')
    await expectAbove(line, actions)

    // The live line and finished answer have different heights. Measure the actual reading
    // position after the answer lands.
    const log = page.getByRole('main').getByRole('log')
    await expect.poll(() => log.evaluate(el => el.scrollHeight - el.scrollTop - el.clientHeight)).toBeLessThanOrEqual(2)
    // It opens where it is, and the answer makes room.
    const { y } = await boxOf(line)
    await line.press('Enter')
    await expect(line).toHaveAttribute('aria-expanded', 'true')
    await expect(between).toBeVisible()
    await expect(inside).toContainText('Used a skill')
    await expect(inside).toContainText('Search site catalog')
    await expect(inside).toContainText('Couldn’t run commands')
    await expect(inside).not.toContainText('notes.md')
    await expectAbove(inside, answer)
    expect(Math.abs((await boxOf(line)).y - y)).toBeLessThanOrEqual(1)
    const { x, width: wide } = await boxOf(inside)
    expect(x).toBeGreaterThanOrEqual(0)
    expect(x + wide).toBeLessThanOrEqual(width)

    await line.press('Enter')
    await expect(inside).toHaveCount(0)
    await expect(line).toBeFocused()
  })
}

const mark = (page: Page) => page.getByRole('main').locator('[data-reply-tools]').last()
const opened = (page: Page) => page.getByRole('dialog', { name: 'Tools used for this reply' })

for (const width of [1280, 720, 390]) {
  test(`a Bot’s chat at ${width} px: every message stays, with the tools a small mark beside the last`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize({ width: 1280, height: 800 })
    await openBot(page)
    await page.setViewportSize({ width, height: 800 })
    await play(page, [...work, ...ending])
    const { answer, between } = turn(page)
    await expect(answer).toBeVisible()
    await expect(between).toBeVisible()
    await expect(page.getByRole('main').locator('[data-turn-work]')).toHaveCount(0)
    await expect(page.getByRole('log')).not.toContainText('Worked for')

    const tools = answer.locator('[data-reply-tools]')
    await expect(tools).toHaveAccessibleName('Used 3 tools, 1 call didn’t work')
    await expect(tools).toHaveText('')
    await tools.press('Enter')
    const details = opened(page)
    await expect(details).toContainText('Used a skill')
    await expect(details).toContainText('Search site catalog')
    await expect(details).toContainText('Couldn’t run commands')
    await expect(details).not.toContainText('notes.md')
    const { x, width: wide } = await boxOf(details)
    expect(x).toBeGreaterThanOrEqual(0)
    expect(x + wide).toBeLessThanOrEqual(width)
    await page.keyboard.press('Escape')
    await expect(details).toHaveCount(0)
    await expect(tools).toBeFocused()
  })
}

test('a Bot’s stopped turn without a reply keeps its tools and says it stopped', async ({ page }) => {
  await openBot(page)
  await play(page, [[0, 'message.start'], ...tool(2, 'terminal'), [40, 'message.complete', { status: 'interrupted' }]])
  await expect(mark(page)).toHaveAccessibleName('Ran commands')
  await mark(page).click()
  await expect(opened(page)).toContainText('Ran commands')
  await expect(page.getByRole('log').getByText('Stopped', { exact: true })).toBeVisible()
})

test('with motion, a session’s work folds away once and leaves nothing behind', async ({ page }) => {
  await openSession(page)
  await play(page, [...work, ...ending])
  const { line, inside } = turn(page)
  await expect(inside).toHaveCount(0)
  await line.click()
  await expect(inside).toHaveCSS('opacity', '1')
  await line.click()
  await expect(inside).toHaveCount(0)
})

for (const [place, open] of [['Bot', openBot], ['Session', openSession]] as const) {
  test(`a ${place} reply keeps inline links without source cards`, async ({ page }) => {
    await open(page)
    const url = 'https://one.example.com/a'
    const web = [
      { title: 'Page mentioned in the reply', url, description: 'First result.' },
      { title: 'A second source', url: 'https://two.example.com/b', description: 'Second result.' }
    ]
    await play(page, [
      [0, 'message.start'],
      [1, 'tool.start', { tool_id: 'search', name: 'web_search', args: { query: 'example' } }],
      [2, 'tool.complete', { tool_id: 'search', name: 'web_search', result: { success: true, data: { web } } }],
      [7, 'message.complete', { text: `شوف [التفاصيل](${url}) هنا.` }]
    ])
    const article = page.getByRole('main').getByRole('article').filter({ hasText: 'التفاصيل' }).last()
    await expect(article.locator('a').filter({ hasText: 'التفاصيل' })).toHaveAttribute('href', url)
    await expect(article.getByRole('region', { name: 'Sources' })).toHaveCount(0)
    await expect(article.getByText('A second source')).toHaveCount(0)
    await expect(article.locator('.bot-side:not([data-message-words])')).toBeHidden()
    if (place === 'Bot') await expect(article.locator('[data-reply-tools]')).toBeVisible()
    else await expect(turn(page).line).toHaveText(/Worked for/)
  })
}
