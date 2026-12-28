/**
 * Sessions in the address: `?sessions` over a chat is its list, `?sessions=<id>` one of its chats open
 * to read. So Back leaves a chat for the list and the list for the chat, and a reload or a link lands
 * where it was. Each entry made here says how many of them to step back over, to close them all at once.
 */
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router'
import type { ChatThread } from '@/model/chat/ChatThread'

const parameter = 'sessions'

interface SessionsState {
  /** History entries between here and the chat; absent when a link or a reload began over the chat. */
  sessionsDepth?: number
}

/** `null` when Sessions isn't open, `''` for the list, else the chat being read. */
export function sessionsAt(search: string): string | null {
  return new URLSearchParams(search).get(parameter)
}

/** `search` with Sessions at `at`, or without it. */
export function withSessions(search: string, at: string | null): string {
  const params = new URLSearchParams(search)
  if (at === null) params.delete(parameter)
  else params.set(parameter, at)
  const text = params.toString()
  return text ? `?${text}` : ''
}

export interface SessionsAddress {
  /** The chat being read, or `null` for the list. */
  reading: string | null
  read: (id: string) => void
  /** From a chat to the list. */
  toList: () => void
  /** Out of Sessions altogether. */
  leave: () => void
}

/** Keeps the open dialog and the address together: `gone` when Back, or another chat, took Sessions off it. */
export function useSessionsAddress(gone: () => void): SessionsAddress {
  const location = useLocation()
  const navigate = useNavigate()
  const at = sessionsAt(location.search)
  const depth = (location.state as SessionsState | null)?.sessionsDepth ?? 0
  const go = useCallback(
    (next: string | null, replace: boolean) => {
      const state = { ...(location.state as object | null), sessionsDepth: replace ? depth : depth + 1 }
      void navigate({ pathname: location.pathname, search: withSessions(location.search, next), hash: location.hash }, { replace, state: next === null ? { ...state, sessionsDepth: undefined } : state })
    },
    [navigate, location, depth]
  )
  const seen = useRef(false)
  const first = useRef(true)
  useEffect(() => {
    if (at !== null) seen.current = true
    else if (seen.current) gone()
    else if (first.current) go('', false)
    first.current = false
  }, [at, gone, go])
  return useMemo(
    () => ({
      reading: at || null,
      read: (id) => go(id, false),
      toList: () => (depth > 0 ? void navigate(-1) : go('', true)),
      leave: () => {
        if (at === null) return
        // A list opened by a link has no chat behind it in the history; its own entry becomes the chat.
        if (depth > 0 && (at === '' || depth > 1)) void navigate(-depth)
        else go(null, true)
      }
    }),
    [at, depth, go, navigate]
  )
}

/** Set while a Sessions dialog is up, so the address it writes doesn't open a second one. */
let showing = 0
export function useSessionsShowing() {
  useEffect(() => {
    showing += 1
    return () => void (showing -= 1)
  }, [])
}

/** Opens Sessions when the address asks: a link, a reload, or Forward. */
export function useSessionsLink(open: () => void, thread: ChatThread | null) {
  const asked = sessionsAt(useLocation().search) !== null
  const ready = thread !== null
  const opening = useRef(open)
  useEffect(() => {
    opening.current = open
  })
  useEffect(() => {
    if (!asked || !ready) return
    // After the dialog that wrote the address, if one did, has counted itself.
    const timer = setTimeout(() => {
      if (showing === 0) opening.current()
    }, 0)
    return () => clearTimeout(timer)
  }, [asked, ready])
}
