import type { ModelTrouble } from '@/model/profile/BotModel'

/** "Back at 14:30", with the day when it isn't today; without a time, that Hermes doesn't know. */
export function troubleWords(trouble: ModelTrouble, now = new Date()): string {
  if (trouble.kind === 'broken') return trouble.message
  if (trouble.kind === 'notOnPlan') return 'Not in this account’s plan.'
  if (trouble.until === null) return 'Its limit is used up. The provider didn’t say until when.'
  const until = new Date(trouble.until)
  const today = until.toDateString() === now.toDateString()
  return `Its limit is used up until ${new Intl.DateTimeFormat(undefined, { ...(today ? {} : { weekday: 'short', day: 'numeric', month: 'short' }), hour: 'numeric', minute: '2-digit' }).format(until)}.`
}
