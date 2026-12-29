/** A search in the list that asked for a session: once its conversation has loaded, Find opens there with the same words. */
import { useEffect, useRef } from 'react'
import { useLoadedFinder } from '@/features/thread/chatFinder'

export function SessionFindRequest({ contactId, query, onDone }: { contactId: string; query: string; onDone: () => void }) {
  const finder = useLoadedFinder(contactId)
  const done = useRef(onDone)
  useEffect(() => { done.current = onDone })
  useEffect(() => {
    if (!finder) return
    finder.open()
    finder.setQuery(query)
    done.current()
  }, [finder, query])
  return null
}
