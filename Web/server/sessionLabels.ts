import { labelOf, maxLabelBatch, type WorkspaceLabel } from '../shared/sessionLabels.js'
import { GatewayError, signInRequired } from './gateway.js'
import type { SavedGateway, StateStore } from './state.js'

const invalid = () => new GatewayError(400, 'bad_labels', 'Check the session names and try again.')

/** Check even read-only requests against the account the browser is displaying. */
function labelsFor(gateway: SavedGateway | undefined, userId: string, provider: string) {
  if (!gateway) throw new GatewayError(404, 'unknown_gateway', 'That gateway is no longer available.')
  if (!gateway.tokens) throw signInRequired()
  if (userId !== gateway.tokens.userId || provider !== gateway.tokens.provider) {
    throw new GatewayError(409, 'account_changed', 'The account changed. Reload and try again.')
  }
  const kept = gateway.sessionLabels
  return kept?.userId === userId && kept.provider === provider ? kept.labels : []
}

/** Merge individual fields within the state store's serialized update. Never accept a replacement snapshot. */
export async function syncLabels(store: StateStore, id: string, body: unknown): Promise<WorkspaceLabel[]> {
  const { userId, provider, initial, changes } = (body ?? {}) as Record<string, unknown>
  if (typeof userId !== 'string' || !userId || typeof provider !== 'string' || !provider || typeof initial !== 'boolean' ||
    !Array.isArray(changes) || changes.length > maxLabelBatch) throw invalid()
  const incoming = changes.map(item => {
    const value = labelOf(item)
    if (!value) throw invalid()
    return value
  })
  if (!incoming.length) return labelsFor((await store.read()).gateways.find(item => item.id === id), userId, provider)
  return store.update(state => {
    const gateway = state.gateways.find(item => item.id === id)
    const saved = labelsFor(gateway, userId, provider)
    const records = new Map(saved.map(item => [item.id, item]))
    for (const change of incoming) {
      const previous = records.get(change.id)
      records.set(change.id, initial ? { ...change, ...previous } : { ...previous, ...change })
    }
    if (records.size > 2000) throw new GatewayError(409, 'label_limit', 'The server has reached its limit of 2,000 named or organized sessions.')
    const labels = [...records.values()]
    gateway!.sessionLabels = { userId, provider, labels }
    return labels
  })
}
