/**
 * What a chat's row above the message box shows besides the box's own parts. The box owns the
 * connection, the plan limit and the queue; a feature that owns another (goals, side work) registers
 * it here once, when its module loads: `render` is the panel its chip opens. What the chip says is
 * `activityChips.ts`, and its place `ComposerBars`'s table, both by `kind`, so a new kind goes in
 * both. Give `shows`, or its chip never leaves.
 */
import type { ReactNode } from 'react'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'

export interface ComposerAccessoryProps {
  gateway: GatewayModel
  contact: Contact
  thread: ChatThread
}

export interface ComposerAccessory {
  /** Its kind in `ComposerBars`'s table (`goal`, `processes`, `allowed`…), unless `kind` says otherwise. */
  id: string
  /** Its place among bars `ComposerBars` doesn't know, which go after the rest. */
  order: number
  /** Whether it shows now. Without it, it always does. */
  shows?: (props: ComposerAccessoryProps) => boolean
  /** Its kind now, when that moves it: a side question waiting to be read ranks higher. */
  kind?: (props: ComposerAccessoryProps) => string
  /** The panel. Rendered as a component, so it may use hooks. */
  render: (props: ComposerAccessoryProps) => ReactNode
  /**
   * Rendered whether it shows or not, outside the row: for what `shows` depends on that only a
   * view learns, such as whether the Bot's computer has a still to show.
   */
  watch?: (props: ComposerAccessoryProps) => ReactNode
}

const accessories: ComposerAccessory[] = []

export function registerAboveComposer(accessory: ComposerAccessory) {
  if (accessories.some((item) => item.id === accessory.id)) return
  accessories.push(accessory)
  accessories.sort((lhs, rhs) => lhs.order - rhs.order)
}

export function composerAccessories(): readonly ComposerAccessory[] {
  return accessories
}
