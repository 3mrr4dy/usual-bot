/** What a chat or a room hands its message box (`MessageBox`). */
import type { ApprovalKeys } from '@/features/composer/approvalKeys'
import type { Mention } from '@/features/composer/slash'
import type { Attachment } from '@/model/chat/attachment'
import type { SlashCommand } from '@/model/chat/slashCommand'
import type { UploadState } from '@/model/chat/threadSending'
import type { DraftQuote } from '@/model/drafts'

/** What a message box needs to send files with a message. A room that can't take them has none. */
export interface AttachmentSending {
  attachments: Attachment[]
  add: (files: Attachment[]) => void
  remove: (attachment: Attachment) => void
  /** A file changed in the box: a long paste you edited. */
  update: (attachment: Attachment) => void
  /** Between turns, or into the queue behind a reply, and not already uploading. */
  canSend: boolean
  isUploading: boolean
  /** How far each file has got, by its ID; rooms don't say. */
  uploads?: ReadonlyMap<string, UploadState>
  /** Chats: Record Voice Note in the + menu. */
  takesVoiceNotes?: boolean
  send: (text: string, files: Attachment[]) => Promise<boolean>
  sent: (files: Attachment[]) => void
}

export interface MessageBoxProps {
  /** A chat's side conversations share one control, whatever their number. */
  sideQuestions?: (size: number, focus: () => void) => import('react').ReactNode
  /** The chat or room this box writes to. */
  conversation: string
  gatewayId: string
  /** What's typed and not sent: the conversation's draft, or the edit's text. */
  text: string
  onText: (text: string) => void
  placeholder: string
  isRunning: boolean
  canSend: boolean
  /** Why nothing can be sent right now, in words: greyed Send says it. */
  cantSend: string | null
  stopLabel: string
  /** The Bot's colour on Send and the call; `null` in a room. */
  accent: string | null
  mentions?: Mention[]
  attaching?: AttachmentSending | null
  /** Messages you're replying to, quoted in front of your words, and words you picked from them, among yours (`at`). */
  quotes: DraftQuote[]
  onQuotes: (quotes: DraftQuote[]) => void
  /** Words just picked from a message, to put at the cursor. */
  insertion?: { quote: DraftQuote | null; take: () => void } | null
  /** Chats only: you're rewriting a message of yours; Send replaces it. */
  editing?: { label: string; stop: () => void } | null
  startCall?: (() => void) | null
  /** While a call runs it has the microphone, so the box offers no mic or call. */
  inCall?: boolean
  /** Whose speech-to-text hears dictation: the chat's Bot, or `null` in a room (the gateway's own). */
  transcriptionContactId: string | null
  /** Skills and commands to offer after `/`; reloaded each time the menu opens. */
  commands?: { list: SlashCommand[]; load: () => void } | null
  /** Text given back to the box (`/retry`, a queued message's Edit, a failed room message). */
  prefill?: { text: string | null; take: () => void; ahead: boolean } | null
  /** Chats only, while a reply runs: queues the message for when the reply ends, where Send steers it. */
  queue?: ((text: string) => void) | null
  send: (text: string) => void
  stop: () => void
  /** Goes up when something wants the box focused: a quote added, Edit. */
  focusRequests: number
  phone: boolean
  /** The oldest approval waiting above, which Return, 1 and 2 answer while the box is empty (`approvalKeys.ts`). */
  approvalKeys?: ApprovalKeys | null
}
