/** Behind the profile's gear: what this chat runs on (its model, thinking and memory), and Edit Profile. */
import { Palette } from 'lucide-react'
import { type ProfilePageProps, profileSectionExtensions } from '@/features/profile/extensions'
import { ProfileButton, ProfileForm, ProfileSection } from '@/features/profile/ProfileParts'

export function SettingsPage({ gateway, contact, layout, open }: ProfilePageProps & { layout: 'panel' | 'page'; open: (page: string) => void }) {
  return (
    <ProfileForm>
      {profileSectionExtensions()
        .filter((section) => section.inSettings)
        .map((section) => (
          <div key={section.id} className="empty:hidden">
            {section.render({ gateway, contact, layout, open })}
          </div>
        ))}
      <ProfileSection title="Bot">
        <ProfileButton icon={Palette} opens onClick={() => open('edit')}>
          Edit Profile
        </ProfileButton>
      </ProfileSection>
    </ProfileForm>
  )
}
