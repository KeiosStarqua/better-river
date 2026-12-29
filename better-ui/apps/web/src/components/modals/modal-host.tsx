import { CreateRoomModal } from '#/components/rooms/create-room-modal'
import { JoinWithCodeModal } from '#/components/rooms/join-with-code-modal'
import { EditRoomModal } from '#/components/rooms/edit-room-modal'
import { NotificationModal } from '#/components/rooms/notification-modal'
import { ReceiveInvitationModal } from '#/components/invites/receive-invitation-modal'
import { MemberInfoModal } from '#/components/members/member-info-modal'
import { InviteMemberModal } from '#/components/members/invite-member-modal'
import { SwitchIdentityModal } from '#/components/members/switch-identity-modal'

export function ModalHost() {
  return (
    <>
      <CreateRoomModal />
      <JoinWithCodeModal />
      <EditRoomModal />
      <NotificationModal />
      <ReceiveInvitationModal />
      <MemberInfoModal />
      <InviteMemberModal />
      <SwitchIdentityModal />
    </>
  )
}
