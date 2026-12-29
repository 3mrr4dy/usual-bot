/**
 * What one Bot remembers, in Settings › Memory and on its profile: searched, by where it's kept, each
 * opened to read whole, reword or delete. Changes the Bot wants to make come first when Hermes
 * is set to ask about them. Nothing here is changed without a press that says so.
 */
import { ChevronRight, LoaderCircle } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { FieldNote, ProfileFailure, ProfileNote, ProfileSection } from '@/features/profile/ProfileParts'
import { SheetForm } from '@/features/profile/SheetForm'
import { Confirm } from '@/features/settings/gateway/Confirm'
import { SearchField } from '@/features/settings/SearchField'
import { SettingsSkeleton } from '@/features/settings/SettingsSkeleton'
import { describeError } from '@/gateway/errors'
import { matchesMemory, type Memory, type MemoryList, memoryProblem, type MemorySource, type PendingMemory } from '@/model/memory/MemoryList'
import { useModel } from '@/model/observable'

const sources: MemorySource[] = ['notes', 'you']
const sourceTitle = (source: MemorySource) => (source === 'you' ? 'About you' : 'Its notes')
const shownAtFirst = 12

export function Memories({ list: shared, agentName, online }: { list: MemoryList; agentName: string; online: boolean }) {
  const list = useModel(shared)
  const [query, setQuery] = useState('')
  const [opened, setOpened] = useState<Memory | null>(null)
  useEffect(() => {
    if (online) void list.refresh()
  }, [list, online])
  const words = query.trim()
  const found = list.entries.filter((entry) => matchesMemory(entry, words))
  const cut = words !== '' && list.entries.some((entry) => entry.isCut)

  if (list.phase !== 'ready') {
    return (
      <ProfileSection title="Memory">
        {list.phase === 'unsupported' ? (
          <ProfileNote>This gateway’s Hermes can’t show what a Bot remembers. Update Hermes to read and change it here.</ProfileNote>
        ) : !online ? (
          <ProfileNote>Memories load when the gateway is back online.</ProfileNote>
        ) : list.phase === 'failed' ? (
          <ProfileFailure message={list.failure ?? ''} retry={() => list.refresh()} />
        ) : (
          <SettingsSkeleton label="Loading memories" rows={5} />
        )}
      </ProfileSection>
    )
  }
  return (
    <div className="flex flex-col gap-5">
      {list.entries.length > 0 && <SearchField label="Search memories" value={query} onChange={setQuery} />}
      {list.pending.length > 0 && !words && (
        <ProfileSection title="Waiting for your OK">
          {list.pending.map((change) => (
            <Waiting key={change.id} change={change} list={list} agentName={agentName} online={online} />
          ))}
        </ProfileSection>
      )}
      {!words && list.pendingState === 'elsewhere' && (
        <FieldNote>
          Changes waiting for your OK can’t be shown here on this gateway’s Hermes. To see them, send <bdi className="font-mono text-ink">/memory pending</bdi> in {agentName}’s chat.
        </FieldNote>
      )}
      {!words && online && list.pendingState === 'failed' && (
        <ProfileSection title="Waiting for your OK">
          <ProfileFailure message="Couldn’t check for changes waiting for your OK. There may be some." retry={() => list.refresh()} />
        </ProfileSection>
      )}
      {list.problem && <FieldNote tone="danger">{list.problem}</FieldNote>}
      {list.entries.length === 0 ? (
        <ProfileSection title="Memory">
          <ProfileNote>Nothing yet. Ask {agentName} in a chat to remember something.</ProfileNote>
        </ProfileSection>
      ) : found.length === 0 ? (
        <ProfileSection title="Memory">
          <ProfileNote>No memories match “{words}”.</ProfileNote>
        </ProfileSection>
      ) : (
        sources.map((source) => <Kept key={source} source={source} entries={found.filter((entry) => entry.source === source)} all={words !== ''} open={setOpened} />)
      )}
      <FieldNote>
        {cut && 'Search reads the start of very long memories. '}
        {list.failure ? `This list may be old: ${list.failure} ` : ''}
        Only {agentName} uses these. New chats start with them; a chat already open may not have your changes yet.
        {list.service && ` ${agentName} also uses ${list.service}, and Hermes doesn’t list what that keeps.`}
      </FieldNote>
      {opened && <MemorySheet key={opened.id} list={list} entry={opened} agentName={agentName} online={online} close={() => setOpened(null)} />}
    </div>
  )
}

function Kept({ source, entries, all, open }: { source: MemorySource; entries: Memory[]; all: boolean; open: (entry: Memory) => void }) {
  const [showsAll, setShowsAll] = useState(false)
  if (entries.length === 0) return null
  const shown = all || showsAll ? entries : entries.slice(0, shownAtFirst)
  return (
    <ProfileSection title={`${sourceTitle(source)} · ${entries.length.toLocaleString()}`}>
      {shown.map((entry) => (
        <button
          key={entry.id}
          type="button"
          onClick={() => open(entry)}
          className="flex min-h-11 w-full cursor-pointer items-center gap-3 px-3.5 py-2.5 text-start text-[14px] text-ink outline-none transition-colors duration-100 hover:bg-selection focus-visible:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
        >
          <span dir="auto" className="line-clamp-2 min-w-0 flex-1 leading-snug [overflow-wrap:anywhere]">
            {entry.text}
          </span>
          <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-secondary-ink rtl:-scale-x-100" />
        </button>
      ))}
      {shown.length < entries.length && (
        <div className="px-2 py-1">
          <Button type="button" variant="ghost" size="sm" onClick={() => setShowsAll(true)}>
            Show All {entries.length}
          </Button>
        </div>
      )}
    </ProfileSection>
  )
}

/** A change the Bot wants to make: what goes, what comes, and your answer. */
function Waiting({ change, list, agentName, online }: { change: PendingMemory; list: MemoryList; agentName: string; online: boolean }) {
  const busy = list.answering.has(change.id)
  return (
    <div className="flex flex-col gap-2 px-3.5 py-2.5 text-[14px]">
      <span className="text-[12px] text-secondary-ink">{sourceTitle(change.source)}</span>
      {change.changes.length === 0 && <p className="text-ink">{change.summary || 'Hermes can’t show this change.'}</p>}
      {change.changes.map(({ before, after }, index) => (
        <div key={index} className="flex flex-col gap-1 leading-snug [overflow-wrap:anywhere] whitespace-pre-wrap">
          {before && (
            <p dir="auto" className="text-secondary-ink line-through">
              <span className="sr-only">Removes: </span>
              {before}
            </p>
          )}
          {after && (
            <p dir="auto" className="text-ink">
              <span className="sr-only">Saves: </span>
              {after}
            </p>
          )}
        </div>
      ))}
      {change.isStale && <p className="text-[12.5px] text-needs-you-ink">What this changes isn’t there any more, so it can’t be saved.</p>}
      <div className="flex flex-wrap items-center gap-2">
        {/* With nothing to read there's nothing to agree to. */}
        <Button type="button" size="sm" disabled={!online || busy || change.isStale || change.changes.length === 0} onClick={() => void list.answer(change, true)}>
          Let {agentName} Save It
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={!online || busy} onClick={() => void list.answer(change, false)}>
          Don’t Save
        </Button>
        {busy && <LoaderCircle role="status" aria-label="Sending your answer" className="size-3.5 animate-spin text-secondary-ink" />}
      </div>
    </div>
  )
}

function MemorySheet({ list, entry, agentName, online, close }: { list: MemoryList; entry: Memory; agentName: string; online: boolean; close: () => void }) {
  /** The whole entry as it was read; `null` until then. */
  const [seen, setSeen] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [asks, setAsks] = useState<'delete' | 'leave' | null>(null)
  useEffect(() => {
    let current = true
    list.read(entry).then(
      (whole) => {
        if (!current) return
        setSeen(whole)
        setText(whole)
      },
      (error) => current && setProblem(describeError(error))
    )
    return () => {
      current = false
    }
  }, [list, entry])
  const dirty = seen !== null && text.trim() !== seen.trim()
  const leave = () => (dirty ? setAsks('leave') : close())
  const write = async (next: string | null) => {
    if (seen === null) return
    setBusy(next === null ? 'Deleting…' : 'Saving…')
    setProblem(null)
    try {
      await list.write(entry, seen, next)
      close()
    } catch (error) {
      setProblem(describeError(error))
      setBusy(null)
    }
  }
  return (
    <SheetForm
      title={sourceTitle(entry.source)}
      description={`Something ${agentName} remembers`}
      cancel={leave}
      busy={busy}
      action={{ title: 'Save', enabled: online && dirty && memoryProblem(text) === null, perform: () => void write(text) }}
      extra={
        <Button type="button" variant="ghost" size="sm" className="text-danger hover:text-danger" disabled={!online || seen === null || busy !== null} onClick={() => setAsks('delete')}>
          Delete…
        </Button>
      }
    >
      {seen === null ? (
        !problem && <SettingsSkeleton label="Loading this memory" rows={3} />
      ) : (
        <Textarea aria-label="Memory" dir="auto" value={text} onChange={(event) => setText(event.target.value)} className="min-h-40 bg-surface text-[14px] leading-relaxed" />
      )}
      <p className="text-[12.5px] text-secondary-ink">
        {entry.source === 'you' ? `${agentName} keeps this about you, in USER.md.` : `${agentName} wrote this down for itself, in MEMORY.md.`}
      </p>
      {dirty && memoryProblem(text) && <p className="text-[13px] text-secondary-ink">{memoryProblem(text)}</p>}
      {problem && (
        <p role="alert" className="text-[13px] text-danger">
          {problem}
        </p>
      )}
      <Confirm
        open={asks === 'delete'}
        onOpenChange={(open) => !open && setAsks(null)}
        title="Delete this memory?"
        message={`${agentName} forgets it from its next chat. Hermes keeps no copy to bring back.`}
        verb="Delete"
        onConfirm={() => void write(null)}
      />
      <Confirm open={asks === 'leave'} onOpenChange={(open) => !open && setAsks(null)} title="Leave without saving?" message="What you changed here is lost." verb="Leave" onConfirm={close} />
    </SheetForm>
  )
}
