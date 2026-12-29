/** What Settings › Notifications says about a browser's own switches and a gateway that's away. */
import { isAppleMobile, isStandalone } from '@/model/notifications/platform'

/** Where this browser keeps the switch for a site you blocked. */
export function unblockWords(userAgent = navigator.userAgent, touchPoints = navigator.maxTouchPoints, installed = isStandalone()): string {
  if (isAppleMobile(userAgent, touchPoints)) return 'Allow them in the Settings app, under Notifications › Usual Bot.'
  if (/Android/.test(userAgent) && installed) return 'Allow them in Android’s settings, under Apps › Usual Bot › Notifications.'
  if (/Firefox\//.test(userAgent)) return 'Select the icon beside the address and clear the block on notifications.'
  if (/Safari\//.test(userAgent) && !/Chrome\/|Chromium\//.test(userAgent)) return 'Allow them in Safari’s settings, under Websites › Notifications.'
  return 'Select the icon beside the address, open the site’s settings and allow notifications.'
}

/** `signedUp`: this browser was added before the connection went. */
export function offlineWords(signedUp: boolean): string {
  return signedUp
    ? 'Usual Bot can’t reach your gateway right now. This browser stays signed up, and you can send a test once it’s back.'
    : 'Usual Bot can’t reach your gateway right now. This browser is checked again once it’s back.'
}
