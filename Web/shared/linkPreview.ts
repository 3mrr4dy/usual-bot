/**
 * The link preview route between the page and our server (server/linkPreview.ts). A browser can't
 * read another site's page, so our server fetches it, as LinkPresentation does on the Mac.
 */

export const linkPreviewPath = '/api/link-preview'

/** What a page says about itself: its title, and its icon as a small `data:` URL. */
export interface LinkPreviewInfo {
  title: string | null
  icon: string | null
  /** A sentence or two on what it holds; absent when the page has none. */
  description?: string
}

const privateSuffixes = ['.localhost', '.local', '.internal', '.intranet', '.lan', '.home', '.corp', '.private', '.home.arpa', '.ts.net', '.onion']
/** Parts of a query's name that carry a way in: `access_token`, `X-Amz-Signature`, `apiKey`. */
const secretName = /(?:^|[-_.])(?:token|key|apikey|sig|signature|secret|password|passwd|pwd|auth|authorization|code|otp|session|sessionid|sid|jwt|ticket|credentials?|invite|nonce)$|(?:token|apikey|signature|secret|password)$/i
/** Opening one does something, or lets whoever has the address in. */
const actingPath = /^(?:unsubscribe|optout|opt-out|reset-password|password-reset|resetpassword|magic-link|magiclink|invite|invites|invitation|join|activate|verify-email|confirm-email|email-verification|webhook|webhooks)$/i
const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i

/** Letters and digits too long to be words: a share link's ID, a reset token. */
const isOpaque = (text: string) => uuid.test(text) || text.split(/[^A-Za-z0-9]+/).some((run) => run.length >= 20 && /\d/.test(run) && /[a-z]/i.test(run))

/**
 * Whether an address is one only you should open: inside a private network, or with something in it
 * that lets its holder in or acts when it's opened. It has no preview, so neither our server nor the
 * site hears of it. Checked in the page and again on the server. It errs towards private: the cost
 * is a preview.
 */
export function isPrivateLink(address: string): boolean {
  let url: URL
  try {
    url = new URL(address)
  } catch {
    return true
  }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password) return true
  const host = url.hostname.toLowerCase().replace(/\.$/, '')
  // A name without a dot is a machine nearby, and a bare address says nothing worth showing.
  if (!host.includes('.') || /^[\d.]+$/.test(host) || privateSuffixes.some((suffix) => host.endsWith(suffix))) return true
  for (const [name, value] of url.searchParams) if (secretName.test(name) || isOpaque(value)) return true
  const parts = url.pathname.split('/').map((part) => {
    try {
      return decodeURIComponent(part)
    } catch {
      return part
    }
  })
  return parts.some((part, index) => {
    if (actingPath.test(part)) return true
    // A commit's hash is long too, and public where the code is.
    if (/^[0-9a-f]{40}$/i.test(part) && /^(?:commits?|blob|tree|raw)$/.test(parts[index - 1] ?? '')) return false
    return isOpaque(part)
  })
}
