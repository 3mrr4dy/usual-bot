/**
 * Save as Prompt… in the menu of a message of yours: the saved prompts' editor with the message's
 * words in it. Nothing is kept until you press Save, and the message box and the chat stay as they are.
 */
import { useEffect, useState } from 'react'
import { announce } from '@/components/announce'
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
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { SnippetEditor, type SnippetDraft } from '@/features/snippets/SnippetEditor'
import { snippetsOf } from '@/features/snippets/snippetLibrary'
import { useActiveGateway } from '@/model/react'

export function SaveMessagePrompt({ text, close }: { text: string; close: () => void }) {
  const active = useActiveGateway()
  const [gateway] = useState(active)
  const [draft, setDraft] = useState<SnippetDraft>({ id: null, title: '', text })
  const [discarding, setDiscarding] = useState(false)

  // Another gateway came up, or this one signed out: its message mustn't be saved after that.
  const gone = gateway === null || active !== gateway
  useEffect(() => {
    if (gone) close()
  }, [gone, close])
  if (gone) return null

  const leave = () => {
    if (draft.title !== '' || draft.text !== text) setDiscarding(true)
    else close()
  }
  const save = () => {
    if (!snippetsOf(gateway).save(null, draft.title, draft.text)) return false
    announce('Prompt saved')
    close()
    return true
  }

  return (
    <Dialog open onOpenChange={(open) => !open && leave()}>
      <DialogContent
        showCloseButton={false}
        className="top-4 flex max-h-[calc(100dvh-2rem)] w-[574px] translate-y-0 flex-col gap-0 overflow-hidden rounded-[20px] border-0 bg-floating p-0 shadow-float sm:top-[88px] sm:max-h-[calc(100dvh-120px)] sm:max-w-[574px]"
      >
        <DialogTitle className="sr-only">Save as Prompt</DialogTitle>
        <DialogDescription className="sr-only">Change the words if you like, then save them as a prompt in this browser. Nothing is sent.</DialogDescription>
        {/* A new prompt has no Delete. */}
        <SnippetEditor draft={draft} onChange={setDraft} save={save} cancel={leave} remove={() => undefined} />
        <AlertDialog open={discarding} onOpenChange={setDiscarding}>
          <AlertDialogContent className="bg-floating shadow-float">
            <AlertDialogHeader>
              <AlertDialogTitle>Discard your changes?</AlertDialogTitle>
              <AlertDialogDescription>What you changed in this prompt isn’t saved.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep Editing</AlertDialogCancel>
              <AlertDialogAction className="bg-destructive text-on-color hover:bg-destructive/90" onClick={close}>
                Discard
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  )
}
