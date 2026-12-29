import { field, int, obj, rows, str } from '@/gateway/json'
import { profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'

function names(value: unknown): string[] {
  return [...new Set(rows(value).flatMap(item => {
    const name = str(item) ?? str(field(item, 'name'))
    return name?.trim() ? [name.trim()] : []
  }))]
}

/** A toolset can be searched on demand. Only the names in tools are already loaded.
 * Do not pass through launch details, environment variables or connector errors. */
export function toolSummary(value: unknown) {
  const info = obj(field(value, 'info')) ?? obj(value)
  if (!info || !(Array.isArray(info.enabled_toolsets) || obj(info.tools) || Array.isArray(info.tools) || int(info.tool_count) !== undefined)) {
    throw new Error('Tool details are unavailable.')
  }
  const availability = obj(info.tool_availability)
  const unavailable = names(availability?.unavailable_toolsets)
  const disabled = names(availability?.disabled_tools)
  const groups = names(info.enabled_toolsets).filter(name => !unavailable.includes(name))
  const loaded = names(Array.isArray(info.tools) ? info.tools : Object.values(obj(info.tools) ?? {}).flat()).filter(name => !disabled.includes(name))
  return { groups, loaded, unavailable, count: int(info.tool_count) ?? loaded.length, approval: str(info.approval_mode), model: str(info.model) }
}

export async function readSessionTools(gateway: GatewayModel, id: string) {
  const contact = gateway.contact(id)
  const link = gateway.onlineLink
  const session = gateway.existingThread(id)?.sessionId
  if (!link || !session || !contact || contact.kind !== 'agent') throw new Error('Chat is offline.')
  const result = await link.request('session.info', { session_id: session, profile: profileOf(contact) })
  if (gateway.onlineLink !== link || gateway.existingThread(id)?.sessionId !== session) throw new Error('Session changed.')
  return toolSummary(result)
}
