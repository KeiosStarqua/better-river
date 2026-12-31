import { useMemo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import {
  ChatCircleIcon,
  CopyIcon,
  CrownIcon,
  ShieldCheckIcon,
  UserPlusIcon,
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
import { IMPERSONATION_WARNING_GLYPH, warningForMember } from '#/lib/confusable'
import { tagReason } from '#/lib/name-collision'
import { sponsorContext, sponsorModeFor } from '#/lib/sponsor'
import { MemberIdTag } from './member-id-tag'
import { useAppStore } from '#/lib/store'
import type { Member } from '#/lib/types'
import { toast } from 'sonner'
import { copyToClipboard } from './clipboard'
import { MemberAvatar } from './member-avatar'

export function MemberInfoModal() {
  const store = useAppStore()
  const memberId = store.ui.memberInfoId
  const [confirmBan, setConfirmBan] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)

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

  const roomMembers = store.activeRoomId
    ? store.membersByRoom[store.activeRoomId] ?? []
    : []
  const activeRoom =
    store.rooms.find((room) => room.id === store.activeRoomId) ?? null
  const sponsorMode = useMemo(() => {
    if (!member) return 'inert' as const
    return sponsorModeFor(sponsorContext(activeRoom?.sponsorOffer), member.id)
  }, [activeRoom?.sponsorOffer, member])
  const warning = member ? warningForMember(member, roomMembers) : null

  const inviter = useMemo(() => {
    if (!member?.invitedById) return null
    return roomMembers.find((item) => item.id === member.invitedById) ?? null
  }, [member, roomMembers])

  if (!member) return null

  const isSelf = member.isSelf || member.id === store.identity.id
  const close = () => {
    setConfirmBan(false)
    store.updateUi({ memberInfoId: null })
  }

  const canModerate =
    store.identity.isOwner ||
    roomMembers.some((item) => item.invitedById === store.identity.id)

  const handleCopyHandle = async () => {
    const ok = await copyToClipboard(`@${member.shortHandle}`)
    if (ok) toast.success('Handle copied to clipboard')
    else toast.error('Could not copy handle')
  }

  const handleBan = async () => {
    setBusy('ban')
    const ok = await store.banMember(member.id)
    setBusy(null)
    if (ok) {
      toast.success(`Banned ${member.displayName}`)
      close()
    }
  }

  const handleDeputy = async () => {
    const add = !member.isDeputy
    setBusy('deputy')
    const ok = await store.setDeputy(member.id, add)
    setBusy(null)
    if (ok) {
      toast.success(add ? 'Deputy appointed' : 'Deputy revoked')
      close()
    }
  }

  const handleSponsor = async () => {
    setBusy('sponsor')
    const ok = await store.sponsorNewcomer(member.id)
    setBusy(null)
    if (ok) close()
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
              {member.nameTag ? (
                <MemberIdTag
                  testId="member-info-title-id-tag"
                  name={member.displayName}
                  tag={member.nameTag}
                />
              ) : null}
              {member.isOwner ? (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-warning-bg px-2 py-0.5 text-[12px] font-medium text-warning-text">
                  <CrownIcon className="size-3" weight="fill" aria-hidden="true" />
                  Owner
                </span>
              ) : null}
              {member.isDeputy ? (
                <span
                  className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border bg-surface px-2 py-0.5 text-[12px] font-medium text-text-secondary"
                  data-testid="member-info-deputy-badge"
                >
                  <ShieldCheckIcon className="size-3" aria-hidden="true" />
                  Deputy
                </span>
              ) : null}
              {warning ? (
                <span
                  role="img"
                  title={warning.tooltip}
                  aria-label={warning.tooltip}
                  data-testid="member-info-impersonation-tag"
                  className="inline-flex shrink-0 items-center gap-1 rounded-full border border-warning/50 bg-warning-bg px-2 py-0.5 text-[12px] font-medium text-warning-text"
                >
                  {IMPERSONATION_WARNING_GLYPH} {warning.label}
                </span>
              ) : null}
              {isSelf ? (
                <span className="shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-[12px] font-medium text-link">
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

        {member.isNewcomer ? (
          <Alert data-testid="member-newcomer-alert">
            <AlertTitle>New member</AlertTitle>
            <AlertDescription>
              Joined without an invitation, so they're limited until a member
              sponsors them.
            </AlertDescription>
          </Alert>
        ) : null}

        {warning ? (
          <Alert data-testid="member-info-impersonation-explanation">
            <WarningCircleIcon aria-hidden="true" />
            <AlertTitle>{warning.label}</AlertTitle>
            <AlertDescription>
              <p>{warning.tooltip}</p>
              <p className="mt-1 text-text-muted">
                Resembles: <span className="font-medium text-text">{warning.impersonatedName}</span>
              </p>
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
          {member.nameTag ? (
            <div
              data-testid="member-info-id-tag"
              className="flex items-start justify-between gap-3"
            >
              <dt className="shrink-0 text-text-muted">Shown as</dt>
              <dd className="min-w-0 text-right text-text-secondary">
                <span>{member.displayName}</span>
                <MemberIdTag
                  testId="member-info-id-tag-value"
                  name={member.displayName}
                  tag={member.nameTag}
                />
                , {tagReason(member.displayName)} The tag is the start of the member ID.
              </dd>
            </div>
          ) : null}
          {inviter ? (
            <div className="flex items-center justify-between gap-3">
              <dt className="text-text-muted">Invited by</dt>
              <dd className="min-w-0 truncate text-right text-text-secondary">
                {inviter.id === store.identity.id ? 'You' : inviter.displayName}
              </dd>
            </div>
          ) : null}
          {member.joinedAt > 0 ? (
            <div className="flex items-center justify-between gap-3">
              <dt className="text-text-muted">Member since</dt>
              <dd className="text-right text-text-secondary">
                {formatDateTime(member.joinedAt)}
              </dd>
            </div>
          ) : null}
        </dl>

        {member.isNewcomer && !isSelf && sponsorMode === 'sponsor' ? (
          <Button
            type="button"
            className="gap-1.5"
            disabled={busy !== null}
            data-testid="member-info-sponsor-button"
            onClick={() => void handleSponsor()}
          >
            <UserPlusIcon className="size-4" aria-hidden="true" />
            {busy === 'sponsor' ? 'Sponsoring…' : 'Sponsor as full member'}
          </Button>
        ) : null}

        {!isSelf && !member.isOwner && canModerate ? (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              className="gap-1.5"
              disabled={busy !== null}
              data-testid={
                member.isDeputy
                  ? 'member-info-revoke-deputy-button'
                  : 'member-info-deputize-button'
              }
              onClick={() => void handleDeputy()}
            >
              <ShieldCheckIcon className="size-4" aria-hidden="true" />
              {member.isDeputy ? 'Revoke deputy' : 'Deputize'}
            </Button>
            <Button
              type="button"
              variant="destructive"
              className="gap-1.5"
              disabled={busy !== null}
              data-testid="member-info-ban-button"
              onClick={() => setConfirmBan(true)}
            >
              Ban member
            </Button>
          </div>
        ) : null}

        {confirmBan ? (
          <div
            className="space-y-2 rounded-lg border border-danger/40 bg-danger/5 p-3 text-sm"
            data-testid="confirm-ban-panel"
          >
            <p className="text-text">
              Ban <span className="font-semibold">{member.displayName}</span>?
              This cannot be undone from the UI.
            </p>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy !== null}
                data-testid="confirm-ban-cancel"
                onClick={() => setConfirmBan(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={busy !== null}
                data-testid="confirm-ban-confirm"
                onClick={() => void handleBan()}
              >
                Yes, ban
              </Button>
            </div>
          </div>
        ) : null}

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
          {!isSelf && store.rooms.length > 1 ? (
            <Button
              variant="outline"
              className="gap-1.5"
              data-testid="member-share-invite-dm-button"
              onClick={() => store.updateUi({ inviteViaDmMemberId: member.id })}
            >
              <UserPlusIcon className="size-4" aria-hidden="true" />
              Share invite via DM
            </Button>
          ) : null}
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
