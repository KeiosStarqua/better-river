import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { PaperPlaneRightIcon } from '@phosphor-icons/react'
import { Button } from '@better-river/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@better-river/ui/components/dialog'
import { Label } from '@better-river/ui/components/label'
import { Textarea } from '@better-river/ui/components/textarea'
import { cn } from '@better-river/ui/lib/utils'
import { useAppStore } from '#/lib/store'
import type { Member } from '#/lib/types'
import { MemberAvatar } from './member-avatar'

export function InviteViaDmModal() {
  const store = useAppStore()
  const memberId = store.ui.inviteViaDmMemberId
  const [selectedRoomId, setSelectedRoomId] = useState('')
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState(false)

  const member = useMemo<Member | null>(() => {
    if (!memberId) return null
    for (const list of Object.values(store.membersByRoom)) {
      const found = list.find((item) => item.id === memberId)
      if (found) return found
    }
    return null
  }, [memberId, store.membersByRoom])

  const currentRoomId = useMemo(() => {
    if (!memberId) return null
    const active = store.activeRoomId
    if (active && (store.membersByRoom[active] ?? []).some((m) => m.id === memberId)) {
      return active
    }
    return (
      store.rooms.find((room) =>
        (store.membersByRoom[room.id] ?? []).some((m) => m.id === memberId),
      )?.id ?? active
    )
  }, [memberId, store.activeRoomId, store.membersByRoom, store.rooms])

  const candidates = useMemo(
    () => store.rooms.filter((room) => room.id !== currentRoomId),
    [currentRoomId, store.rooms],
  )

  useEffect(() => {
    setSelectedRoomId('')
    setMessage('')
    setSending(false)
  }, [memberId])

  if (!memberId) return null

  const close = () => store.updateUi({ inviteViaDmMemberId: null })
  const canSend = Boolean(selectedRoomId) && !sending

  const handleSend = () => {
    if (!canSend || !memberId) return
    setSending(true)
    store.sendDmInvite(memberId, selectedRoomId, message.trim() || undefined)
    setSending(false)
    toast.success('Invitation sent')
    close()
    store.updateUi({ memberInfoId: null })
  }

  return (
    <Dialog open onOpenChange={(next) => { if (!next) close() }}>
      <DialogContent className="sm:max-w-md" data-testid="invite-via-dm-modal">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {member ? (
              <MemberAvatar name={member.displayName} hue={member.avatarHue} size="sm" />
            ) : null}
            <span>
              {member ? `Invite ${member.displayName} to another room` : 'Share an invite via DM'}
            </span>
          </DialogTitle>
          <DialogDescription>
            Pick one of your other rooms. They will receive an invitation card in
            this conversation.
          </DialogDescription>
        </DialogHeader>

        {!member ? (
          <p className="text-sm text-text-muted">This member is not available.</p>
        ) : candidates.length === 0 ? (
          <p className="text-sm text-text-muted">
            You need another room to invite them to. Create or join another room
            first.
          </p>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-text-muted">Room to invite them to</span>
              <div role="radiogroup" aria-label="Room to invite them to" className="flex max-h-52 flex-col gap-1 overflow-y-auto">
                {candidates.map((room) => {
                  const active = selectedRoomId === room.id
                  return (
                    <button
                      key={room.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      data-testid={`invite-room-option-${room.id}`}
                      onClick={() => setSelectedRoomId(room.id)}
                      className={cn(
                        'flex items-center gap-2.5 rounded-lg border px-3 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
                        active
                          ? 'border-link/40 bg-accent-soft text-link'
                          : 'border-border bg-surface/40 text-text hover:bg-surface-hover',
                      )}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{room.name}</span>
                        <span className="block truncate text-xs text-text-muted">
                          {room.memberCount} members
                        </span>
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="invite-via-dm-message" className="text-xs text-text-muted">
                Personal message <span className="font-normal">(optional)</span>
              </Label>
              <Textarea
                id="invite-via-dm-message"
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                maxLength={4000}
                rows={2}
                placeholder="Join our room!"
                data-testid="invite-via-dm-message"
              />
            </div>
          </div>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button
            type="button"
            className="gap-1.5"
            disabled={!canSend}
            data-testid="invite-via-dm-send"
            onClick={handleSend}
          >
            <PaperPlaneRightIcon className="size-4" aria-hidden="true" />
            {sending ? 'Sending…' : 'Send invite'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
