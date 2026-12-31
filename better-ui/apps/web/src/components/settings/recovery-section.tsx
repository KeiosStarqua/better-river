import { ClockCounterClockwiseIcon } from '@phosphor-icons/react'
import { OlderRooms } from '#/components/rooms/older-rooms'
import { SectionCard } from './section-card'

export function RecoverySection() {
  return (
    <SectionCard
      id="recovery"
      title="Room recovery"
      description="Look for rooms and identities left by older versions of Better River on this node."
      icon={<ClockCounterClockwiseIcon className="size-4" />}
    >
      <OlderRooms />
    </SectionCard>
  )
}
