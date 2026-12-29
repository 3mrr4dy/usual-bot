/** What a conversation hands down to its rows without passing it through each one. */
import { createContext } from 'react'

/** The messages to other Bots in this chat still waiting for an answer (`ChatThread.waitingAsks`). */
export const WaitingAsksContext = createContext<ReadonlySet<string>>(new Set())

/**
 * For a line that opens in place: called as you open it, so what's under your pointer stays there
 * instead of the conversation holding on to its end, and once it has closed again.
 */
export const HoldPlaceContext = createContext<(opens: boolean) => void>(() => undefined)
