/** Where a card stands: alone, or among those waiting in a conversation (`CardDeck`). */
import { createContext, useContext } from 'react'

export interface CardPlace {
  isFirst: boolean
  /** Answered or withdrawn, and on its way out: it shows what you chose, and takes no more. */
  isLeaving: boolean
}

export const CardPlaceContext = createContext<CardPlace | null>(null)

/** What you chose in this card, once the chat has taken the answer. An answer that didn't go leaves the card as it was. */
export function useChosen<T>(chosen: T | null): T | null {
  return useContext(CardPlaceContext)?.isLeaving ? chosen : null
}
