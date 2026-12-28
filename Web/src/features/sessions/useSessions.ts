/**
 * A Bot's chats for the Sessions list. The gateway's list, with what this browser holds beside it: the
 * chat in use and the earlier chats it kept show until the gateway answers, and stay when it can't.
 * Once it answers its list stands: it holds the kept chats too. Read again when the link returns or
 * the chat starts over.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { describeError } from '@/gateway/errors'
import type { ChatThread } from '@/model/chat/ChatThread'
import { chatKeeps } from '@/model/chat/chatKeeps'
import { readSessionList, type SessionEntry } from '@/model/chat/sessionCatalog'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'

export function useSessions(gateway: GatewayModel, contact: Contact, thread: ChatThread) {
  const [listed, setListed] = useState<SessionEntry[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [problem, setProblem] = useState<string | null>(null)
  const kept = useModel(chatKeeps(gateway)).earlier(contact.id)
  // An empty history returns a fresh array. It mustn't schedule another request every render.
  const keptVersion = kept.length ? kept : null
  const online = gateway.isDemo || gateway.onlineLink !== null
  const stored = thread.storedSessionId
  const asked = useRef(0)
  const reload = useCallback(() => {
    const ask = ++asked.current
    setLoading(true)
    readSessionList(gateway, contact).then(
      ({ sessions, problem }) => {
        if (ask !== asked.current) return
        setListed(sessions)
        setProblem(problem === 'unsupported' ? 'Update your Usual Bot server to see chats from your other devices.' : problem ? 'Chats from your other devices couldn’t be read.' : null)
        setLoading(false)
      },
      (error: unknown) => {
        if (ask !== asked.current) return
        setProblem(describeError(error))
        setLoading(false)
      }
    )
  }, [gateway, contact])
  useEffect(() => {
    reload()
    const asks = asked
    return () => void asks.current++
  }, [reload, online, stored, keptVersion])

  const line = thread.sidebar.line
  const lineText = line?.text ?? null
  const lineDate = line?.date ?? null
  const entries = useMemo(() => {
    const all = [...(listed ?? [])]
    if (!all.some((entry) => entry.current)) {
      const id = stored ?? ''
      const at = all.findIndex((entry) => entry.id === id)
      if (at >= 0) all[at] = { ...all[at], current: true }
      else all.unshift({ id, endedAt: lineDate ?? 0, startedAt: null, preview: lineText, current: true, source: 'local' })
    }
    if (listed === null) for (const chat of kept) all.push({ ...chat, current: false, source: 'local' })
    return all
  }, [listed, kept, stored, lineText, lineDate])
  return { entries, listed, loading, online, problem, reload }
}
