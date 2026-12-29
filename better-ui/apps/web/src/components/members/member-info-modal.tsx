import { useMemo } from 'react'
import { Link } from '@tanstack/react-router'
import {
  ChatCircleIcon,
  CopyIcon,
  CrownIcon,
  WarningCircleIcon,
} from '@phosphor-icons/react'
import { StatusDot } from '@better-river/ui/components/arc/status-dot/status-dot'
import { Alert, AlertDescription, AlertTitle } from '@better-river/ui/components/alert'
import { Button } from '@better-river/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@better-river/ui/components/dialog'
import { formatDateTime } from '#/lib/format'
import { useAppStore } from '#/lib/store'
import type { Member } from '#/lib/types'
import { toast } from 'sonner'
import { copyToClipboard } from './clipboard'
import { MemberAvatar } from './member-avatar'

export function MemberInfoModal() {
  const store = useAppStore()
  const memberId = store.ui.memberInfoId

  const member = useMemo<Member | null>(() => {
    if (!memberId) return null
    for (const list of Object.values(store.membersByRoom)) {
      const found = list.find((item) => item.id === memberId)
      if (found) return found
    }
    if (memberId === store.identity.id) {
      return {
        id: store.identity.id,
        displayName: store.identity.displayName,
        shortHandle: store.identity.shortHandle,
        avatarHue: store.identity.avatarHue,
        isOwner: store.identity.isOwner ?? false,
        isSelf: true,
        presence: 'online',
        joinedAt: 0,
      }
    }
    return null
  }, [memberId, store.identity, store.membersByRoom])

  if (!member) return null

  const isSelf = member.isSelf || member.id === store.identity.id
  const close = () => store.updateUi({ memberInfoId: null })

  const handleCopyHandle = async () => {
    const ok = await copyToClipboard(`@${member.shortHandle}`)
    if (ok) toast.success('Handle copied to clipboard')
    else toast.error('Could not copy handle')
  }

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) close()
      }}
    >
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md"
        data-testid="member-info-modal"
      >
        <DialogHeader className="items-center gap-3 pt-2 text-center">
          <MemberAvatar
            name={member.displayName}
            hue={member.avatarHue}
            size="xl"
          />
          <div className="flex min-w-0 flex-col items-center gap-1">
            <DialogTitle className="flex flex-wrap items-center justify-center gap-1.5 text-lg font-semibold leading-tight text-text">
              <span className="min-w-0 break-words">{member.displayName}</span>
              {member.isOwner ? (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-warning-bg px-2 py-0.5 text-[11px] font-medium text-warning-text">
                  <CrownIcon className="size-3" weight="fill" aria-hidden="true" />
                  Owner
                </span>
              ) : null}
              {isSelf ? (
                <span className="shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-link">
                  You
                </span>
              ) : null}
            </DialogTitle>
            <DialogDescription className="text-sm text-text-muted">
              @{member.shortHandle}
            </DialogDescription>
          </div>
          <StatusDot status={member.presence} size="sm" showLabel />
        </DialogHeader>

        {member.isBanned ? (
          <Alert variant="destructive" data-testid="member-banned-alert">
            <WarningCircleIcon aria-hidden="true" />
            <AlertTitle>Banned from this room</AlertTitle>
            <AlertDescription>
              This member can no longer send messages in this room.
            </AlertDescription>
          </Alert>
        ) : null}

        {member.bio ? (
          <p className="rounded-lg border border-border bg-surface/50 px-3 py-2.5 text-sm leading-relaxed text-text-secondary">
            {member.bio}
          </p>
        ) : null}

        <dl className="space-y-1.5 rounded-lg border border-border bg-surface/30 px-3 py-2.5 text-sm">
          <div className="flex items-center justify-between gap-3">
            <dt className="text-text-muted">Handle</dt>
            <dd className="min-w-0 truncate text-right font-medium text-text">
              @{member.shortHandle}
            </dd>
          </div>
          {member.joinedAt > 0 ? (
            <div className="flex items-center justify-between gap-3">
              <dt className="text-text-muted">Member since</dt>
              <dd className="text-right text-text-secondary">
                {formatDateTime(member.joinedAt)}
              </dd>
            </div>
          ) : null}
        </dl>

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            variant="outline"
            className="gap-1.5"
            data-testid="member-copy-handle"
            onClick={handleCopyHandle}
          >
            <CopyIcon className="size-4" aria-hidden="true" />
            Copy handle
          </Button>
          {!isSelf ? (
            <Button asChild className="gap-1.5">
              <Link
                to="/dm/$memberId"
                params={{ memberId: member.id }}
                data-testid="member-message-button"
                onClick={() => {
                  store.selectDm(member.id)
                  store.setMobileView('chat')
                  close()
                }}
              >
                <ChatCircleIcon className="size-4" aria-hidden="true" />
                Message
              </Link>
            </Button>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  )
}
