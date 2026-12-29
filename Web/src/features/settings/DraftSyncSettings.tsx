/** Settings › General › Sessions: sharing unsent text between this account's browsers, off until asked, and taking it back. */
import { useState } from 'react'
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
import { Button } from '@/components/ui/button'
import { SettingsToggle } from '@/features/settings/parts'
import { draftSyncOf } from '@/model/chat/draftSync'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'

export function DraftSyncSettings({ gateway }: { gateway: GatewayModel }) {
  const sync = useModel(draftSyncOf(gateway))
  const [confirming, setConfirming] = useState(false)
  const { enabled, deleting } = sync
  return (
    <>
      <SettingsToggle
        label="Sync unsent session drafts"
        note="Keeps the text in your sessions’ message boxes on your private server, readable by whoever runs it, for 30 days after its last change. Turn it on in each browser. Quotes, files, sent or waiting messages, Bots’ chats and the copy a branch starts with aren’t included. Turning it off here leaves the server’s copies."
        checked={enabled}
        disabled={deleting}
        onChange={(on) => sync.setEnabled(on)}
      />
      {(sync.problem || sync.tooLong > 0 || enabled || deleting) && (
        <div className="flex flex-col items-start gap-2 px-3.5 py-2.5">
          {sync.problem && (
            <p role="alert" className="text-[13px] leading-snug text-danger">
              {sync.problem}
            </p>
          )}
          {enabled && sync.tooLong > 0 && (
            <p className="text-[13px] leading-snug text-secondary-ink">{sync.tooLong === 1 ? '1 draft is too long to sync, so it stays in this browser.' : `${sync.tooLong} drafts are too long to sync, so they stay in this browser.`}</p>
          )}
          <div className="flex flex-wrap gap-2">
            {sync.problem && (enabled || deleting) && (
              <Button type="button" variant="outline" size="sm" disabled={sync.busy} onClick={() => void (deleting ? sync.deleteEverywhere() : sync.refresh())}>
                {sync.busy ? 'Trying…' : 'Try Again'}
              </Button>
            )}
            {enabled && (
              <Button type="button" variant="outline" size="sm" className="text-danger" onClick={() => setConfirming(true)}>
                Delete Synced Drafts…
              </Button>
            )}
          </div>
        </div>
      )}
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent className="bg-floating">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete synced drafts from the server?</AlertDialogTitle>
            <AlertDialogDescription>This also turns draft sync off in all your browsers. The text already in each browser’s message boxes stays there.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-danger text-on-color hover:bg-danger/90" onClick={() => void sync.deleteEverywhere()}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
