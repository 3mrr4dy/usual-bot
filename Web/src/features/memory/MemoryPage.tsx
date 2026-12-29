/** The Memory page of a Bot's profile, the same list as Settings › Memory. Registers itself when this module loads. */
import { NotebookPen } from 'lucide-react'
import { Memories } from '@/features/memory/Memories'
import { type ProfilePageProps, registerProfilePage } from '@/features/profile/extensions'
import { ProfileForm } from '@/features/profile/ProfileParts'
import type { MemoryList } from '@/model/memory/MemoryList'
import { useModel } from '@/model/observable'
import { profileFeatures } from '@/model/profile/ProfileFeatures'

/** "3 waiting" before how many there are: those need you. */
export function memoryValue(list: MemoryList): string | null {
  if (list.phase !== 'ready') return null
  if (list.pending.length > 0) return `${list.pending.length} waiting`
  return list.entries.length === 0 ? 'None' : list.entries.length.toLocaleString()
}

const listOf = ({ gateway, contact }: ProfilePageProps) => profileFeatures(gateway).memories(contact)

registerProfilePage({
  id: 'memory',
  title: 'Memory',
  icon: NotebookPen,
  after: 'skills',
  useValue: (props) => memoryValue(useModel(listOf(props))),
  load: (props) => void listOf(props).refresh(),
  render: (props) => (
    <ProfileForm>
      <Memories key={props.contact.id} list={listOf(props)} agentName={props.contact.name} online={props.gateway.linkState.kind === 'online'} />
    </ProfileForm>
  )
})
