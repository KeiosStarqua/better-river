import { useEffect } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { CreateRoomModal } from '#/components/rooms/create-room-modal'
import { JoinWithCodeModal } from '#/components/rooms/join-with-code-modal'
import { EditRoomModal } from '#/components/rooms/edit-room-modal'
import { NotificationModal } from '#/components/rooms/notification-modal'
import { ReceiveInvitationModal } from '#/components/invites/receive-invitation-modal'
import { MemberInfoModal } from '#/components/members/member-info-modal'
import { InviteMemberModal } from '#/components/members/invite-member-modal'
import { InviteViaDmModal } from '#/components/members/invite-via-dm-modal'
import { SwitchIdentityModal } from '#/components/members/switch-identity-modal'

function DeepLinkWatcher() {
  const navigate = useNavigate()
  useEffect(() => {
    const hash = window.location.hash
    if (hash.startsWith('#/public-room') || hash.startsWith('#/invites')) return
    const params = new URLSearchParams(window.location.search)
    let room = params.get('room')
    const invitation = params.get('invitation') ?? params.get('code')
    if (!room && !invitation) {
      const match = hash.match(/[?&]room=([^&#]+)/)
      if (match?.[1]) {
        try {
          room = decodeURIComponent(match[1])
        } catch {
          room = match[1]
        }
      }
    }
    if (room) {
      void navigate({ to: '/public-room', search: { room }, replace: true })
    } else if (invitation) {
      void navigate({ to: '/invites', replace: true })
    }
  }, [navigate])
  return null
}

export function ModalHost() {
  return (
    <>
      <DeepLinkWatcher />
      <CreateRoomModal />
      <JoinWithCodeModal />
      <EditRoomModal />
      <NotificationModal />
      <ReceiveInvitationModal />
      <MemberInfoModal />
      <InviteMemberModal />
      <InviteViaDmModal />
      <SwitchIdentityModal />
    </>
  )
}
