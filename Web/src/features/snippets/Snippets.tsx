/**
 * Saved prompts, opened from the message box: search and insert one, or save, change and delete
 * them. One with blanks, such as {{domain}}, asks for them first. Inserting only fills the message
 * box; you send it. Laid out as the command palette.
 * Web only for now: the Apple apps have no counterpart.
 */
import { Command as CommandPrimitive } from 'cmdk'
import { FilePlus2, Pencil, Plus, Search, TextQuote, type LucideIcon } from 'lucide-react'
import { useRef, useState } from 'react'
import { announce } from '@/components/announce'
import { IconButton } from '@/components/IconButton'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog'
import { Command, CommandGroup, CommandItem, CommandList } from '@/components/ui/command'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { shownDirection, useFieldDirection } from '@/features/composer/composerBidi'
import { formatCombo, isAppleKeyboard } from '@/features/shell/keyboard'
import { PromptFields } from '@/features/snippets/PromptFields'
import { promptVariables } from '@/features/snippets/promptVariables'
import { SnippetEditor, type SnippetDraft } from '@/features/snippets/SnippetEditor'
import { matchingSnippets, snippetsOf, snippetTitle, type Snippet, type SnippetLibrary } from '@/features/snippets/snippetLibrary'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'

interface SnippetsProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  gateway: GatewayModel
  /**
   * Puts text in the message box, without sending it. Called once the dialog has closed and let go
   * of the focus, so it can focus the box.
   */
  insert: (text: string) => void
  /** What's in the message box now, offered as a new prompt. */
  draft: string
}

export function Snippets(props: SnippetsProps) {
  return <SnippetsDialog key={props.gateway.id} {...props} />
}

/** What's asked before it happens: deleting a prompt, or leaving changes behind. */
type Question = { kind: 'delete' } | { kind: 'discard'; leave: () => void }

function SnippetsDialog({ open, onOpenChange, gateway, insert, draft }: SnippetsProps) {
  const library = useModel(snippetsOf(gateway))
  const [editing, setEditing] = useState<{ start: SnippetDraft; now: SnippetDraft } | null>(null)
  /** The prompt whose blanks are being filled in. */
  const [filling, setFilling] = useState<Snippet | null>(null)
  const [question, setQuestion] = useState<Question | null>(null)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState('')
  const inserting = useRef<(() => void) | null>(null)

  // Each opening starts at the list, however the last one ended.
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    setEditing(null)
    setFilling(null)
    setQuestion(null)
    if (open) {
      setQuery('')
      setSelected('')
    }
  }

  const edit = (start: SnippetDraft) => setEditing({ start, now: start })
  const showList = () => setEditing(null)
  const leaveEditor = (leave: () => void) => {
    const changed = editing && (editing.now.title !== editing.start.title || editing.now.text !== editing.start.text)
    if (changed) setQuestion({ kind: 'discard', leave })
    else leave()
  }
  const save = () => {
    if (!editing) return false
    const kept = library.save(editing.now.id, editing.now.title, editing.now.text)
    if (!kept) return false
    announce('Prompt saved')
    setQuery('')
    setSelected(kept.id)
    showList()
    return true
  }
  const remove = () => {
    if (!editing?.now.id || !library.remove(editing.now.id)) return
    announce('Prompt deleted')
    setSelected('')
    showList()
  }
  const insertText = (snippet: Snippet, text: string) => {
    library.used(snippet.id)
    inserting.current = () => insert(text)
    onOpenChange(false)
  }
  const choose = (snippet: Snippet) => {
    if (promptVariables(snippet.text).length) setFilling(snippet)
    else insertText(snippet, snippet.text)
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : leaveEditor(() => onOpenChange(false)))}>
      <DialogContent
        showCloseButton={false}
        className="top-4 flex max-h-[calc(100dvh-2rem)] w-[574px] translate-y-0 flex-col gap-0 overflow-hidden rounded-[20px] border-0 bg-floating p-0 shadow-float sm:top-[88px] sm:max-h-[calc(100dvh-120px)] sm:max-w-[574px]"
        onEscapeKeyDown={(event) => {
          if (!editing && !filling) return
          event.preventDefault()
          if (editing) leaveEditor(showList)
          // While an input method composes, Escape is for it.
          else if (!event.isComposing) setFilling(null)
        }}
        onCloseAutoFocus={(event) => {
          const run = inserting.current
          if (!run) return
          inserting.current = null
          event.preventDefault()
          run()
        }}
      >
        <DialogTitle className="sr-only">Saved Prompts</DialogTitle>
        <DialogDescription className="sr-only">Choose a prompt to put in the message box. It isn’t sent until you send it.</DialogDescription>
        {editing ? (
          <SnippetEditor
            draft={editing.now}
            onChange={(now) => setEditing({ ...editing, now })}
            save={save}
            cancel={() => leaveEditor(showList)}
            remove={() => setQuestion({ kind: 'delete' })}
          />
        ) : filling ? (
          <PromptFields
            title={snippetTitle(filling)}
            prompt={filling.text}
            insert={(text) => insertText(filling, text)}
            cancel={() => setFilling(null)}
          />
        ) : (
          <SnippetList library={library} query={query} setQuery={setQuery} selected={selected} setSelected={setSelected} draft={draft} choose={choose} edit={edit} />
        )}
        <QuestionDialog question={question} close={() => setQuestion(null)} remove={remove} />
      </DialogContent>
    </Dialog>
  )
}

function SnippetList({
  library,
  query,
  setQuery,
  selected,
  setSelected,
  draft,
  choose,
  edit
}: {
  library: SnippetLibrary
  query: string
  setQuery: (query: string) => void
  selected: string
  setSelected: (id: string) => void
  draft: string
  choose: (snippet: Snippet) => void
  edit: (start: SnippetDraft) => void
}) {
  const direction = useFieldDirection(query)
  const apple = isAppleKeyboard()
  const editKeys = formatCombo(apple ? { key: 'e', meta: true } : { key: 'e', ctrl: true }, apple)
  const shown = matchingSnippets(library.items, query)
  const editSnippet = ({ id, title, text }: Snippet) => edit({ id, title, text })

  return (
    <Command
      shouldFilter={false}
      loop
      label="Saved prompts"
      value={selected}
      onValueChange={setSelected}
      className="h-auto min-h-0 rounded-none bg-transparent"
      onKeyDown={(event) => {
        const held = apple ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
        // By `code` too: an Arabic keyboard types ث on the E key.
        if (!held || event.shiftKey || event.altKey || (event.key.toLowerCase() !== 'e' && event.code !== 'KeyE')) return
        event.preventDefault()
        const snippet = shown.find((item) => item.id === selected)
        if (snippet) editSnippet(snippet)
      }}
    >
      <div className="flex h-[52px] shrink-0 items-center gap-2.5 border-b border-border px-[18px]">
        <Search className="size-4 shrink-0 text-secondary-ink" aria-hidden="true" />
        <CommandPrimitive.Input
          autoFocus
          value={query}
          {...direction}
          onValueChange={setQuery}
          placeholder="Search saved prompts"
          className="h-full min-w-0 flex-1 bg-transparent text-start text-[16px] text-ink outline-none placeholder:text-secondary-ink sm:text-[15px]"
        />
      </div>
      <CommandList className="max-h-[400px] min-h-0 p-2">
        {shown.length === 0 && (
          <p role="status" className="px-2.5 py-5 text-center text-[13px] text-secondary-ink">
            {query.trim() ? 'No saved prompts match. Try other words.' : 'Save instructions you use often, then insert them here. They stay in this browser.'}
          </p>
        )}
        {shown.length > 0 && (
          <CommandGroup className="p-0">
            {shown.map((snippet) => (
              <div key={snippet.id} role="presentation" className="flex items-center gap-1">
                <CommandItem value={snippet.id} onSelect={() => choose(snippet)} className="h-[50px] min-w-0 flex-1 gap-3 rounded-[12px] px-2.5">
                  <RowIcon icon={TextQuote} />
                  <Row title={snippetTitle(snippet)} detail={snippet.title ? snippet.text : undefined} />
                </CommandItem>
                <IconButton
                  label={`Edit ${snippetTitle(snippet)}`}
                  tip={`Edit (${editKeys})`}
                  icon={Pencil}
                  look="plain"
                  // cmdk takes Enter anywhere in the list as choosing the highlighted row.
                  onKeyDown={(event) => event.key === 'Enter' && event.stopPropagation()}
                  onClick={() => editSnippet(snippet)}
                />
              </div>
            ))}
          </CommandGroup>
        )}
        <CommandGroup className="p-0">
          {draft.trim() !== '' && (
            <CommandItem value="action:draft" onSelect={() => edit({ id: null, title: '', text: draft })} className="h-[50px] gap-3 rounded-[12px] px-2.5">
              <RowIcon icon={FilePlus2} />
              <Row title="Save Current Message…" detail={draft} />
            </CommandItem>
          )}
          <CommandItem value="action:new" onSelect={() => edit({ id: null, title: '', text: '' })} className="h-[50px] gap-3 rounded-[12px] px-2.5">
            <RowIcon icon={Plus} />
            <Row title="New Prompt…" />
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </Command>
  )
}

function RowIcon({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span className="grid size-8 shrink-0 place-items-center text-secondary-ink">
      <Icon className="size-[17px]" strokeWidth={1.75} aria-hidden="true" />
    </span>
  )
}

function Row({ title, detail }: { title: string; detail?: string }) {
  // A row shows one line, so a long prompt needn't be laid out whole.
  const preview = detail?.trim().slice(0, 200)
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-px text-start">
      <span dir={shownDirection(title)} className="truncate text-[14px] font-medium text-ink">{title}</span>
      {preview && <span dir={shownDirection(preview)} className="truncate text-[12.5px] text-secondary-ink">{preview}</span>}
    </span>
  )
}

function QuestionDialog({ question, close, remove }: { question: Question | null; close: () => void; remove: () => void }) {
  const deleting = question?.kind === 'delete'
  return (
    <AlertDialog open={question !== null} onOpenChange={(open) => !open && close()}>
      <AlertDialogContent className="bg-floating shadow-float">
        <AlertDialogHeader>
          <AlertDialogTitle>{deleting ? 'Delete this prompt?' : 'Discard your changes?'}</AlertDialogTitle>
          <AlertDialogDescription>{deleting ? 'It’s deleted from this browser and can’t be brought back.' : 'What you changed in this prompt isn’t saved.'}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{deleting ? 'Cancel' : 'Keep Editing'}</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive text-on-color hover:bg-destructive/90"
            onClick={() => (question?.kind === 'discard' ? question.leave() : remove())}
          >
            {deleting ? 'Delete' : 'Discard'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
