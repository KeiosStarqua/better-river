import type { BridgeIdentity, Member, Room } from './types'

export type RoomRelation = 'owner' | 'deputy' | 'member' | 'newcomer' | 'none'

export interface IdentityRoomLink {
  roomId: string
  roomName: string
  roomAvatarHue: number
  isCurrent: boolean
  isKept: boolean
  relation: RoomRelation
  names: string[]
}

export interface RiverIdentity {
  id: string
  name: string
  aliases: string[]
  avatarHue: number
  isOwner: boolean
  rooms: IdentityRoomLink[]
}

export interface IdentityStats {
  total: number
  rooms: number
  shared: number
  keptOnly: number
}

type RoomInput = Pick<Room, 'id' | 'name' | 'avatarHue'>

interface IdentityAccumulator {
  id: string
  avatarHue: number
  links: IdentityRoomLink[]
}

function cleanName(value: string | null | undefined): string | null {
  const trimmed = value?.trim()
  return trimmed ? trimmed : null
}

export function collectIdentities(
  rooms: RoomInput[],
  membersByRoom: Record<string, Member[]>,
  identitiesByRoom: Record<string, BridgeIdentity[]>,
): RiverIdentity[] {
  const byId = new Map<string, IdentityAccumulator>()

  const ensure = (id: string, avatarHue: number): IdentityAccumulator => {
    const existing = byId.get(id)
    if (existing) return existing
    const next: IdentityAccumulator = {
      id,
      avatarHue,
      links: [],
    }
    byId.set(id, next)
    return next
  }

  for (const room of rooms) {
    const members = membersByRoom[room.id] ?? []
    const ownIdentities = identitiesByRoom[room.id] ?? []
    const membersById = new Map(members.map((member) => [member.id, member]))
    const ownById = new Map(ownIdentities.map((identity) => [identity.id, identity]))

    // The bridge lists the current identity and every kept identity for the
    // room. Fall back to self-flagged members for snapshots without that list.
    for (const member of members) {
      if (!member.isSelf || ownById.has(member.id)) continue
      ownById.set(member.id, {
        id: member.id,
        displayName: member.displayName,
        shortHandle: member.shortHandle,
        avatarHue: member.avatarHue,
        isCurrent: true,
        isMember: true,
        isOwner: member.isOwner,
      })
    }

    for (const [id, own] of ownById) {
      const member = membersById.get(id)
      const accumulator = ensure(id, own.avatarHue ?? member?.avatarHue ?? 210)

      let relation: RoomRelation = 'none'
      if (member?.isOwner || own.isOwner) relation = 'owner'
      else if (member?.isDeputy) relation = 'deputy'
      else if (member?.isNewcomer) relation = 'newcomer'
      else if (member || own.isMember) relation = 'member'

      const names = new Set<string>()
      const ownName = cleanName(own.displayName)
      if (ownName) names.add(ownName)
      const memberName = cleanName(member?.displayName)
      if (memberName) names.add(memberName)

      accumulator.links.push({
        roomId: room.id,
        roomName: room.name,
        roomAvatarHue: room.avatarHue,
        isCurrent: own.isCurrent,
        isKept: !own.isCurrent,
        relation,
        names: [...names],
      })
    }
  }

  const result: RiverIdentity[] = []
  for (const accumulator of byId.values()) {
    const nameCounts = new Map<string, number>()
    for (const link of accumulator.links) {
      for (const name of link.names) {
        nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1)
      }
    }
    const sortedNames = [...nameCounts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([name]) => name)
    const primaryName = sortedNames[0] ?? 'Unnamed identity'
    result.push({
      id: accumulator.id,
      name: primaryName,
      aliases: sortedNames.slice(1),
      avatarHue: accumulator.avatarHue,
      isOwner: accumulator.links.some((link) => link.relation === 'owner'),
      rooms: accumulator.links,
    })
  }

  result.sort(
    (a, b) =>
      b.rooms.length - a.rooms.length ||
      a.name.localeCompare(b.name) ||
      a.id.localeCompare(b.id),
  )
  return result
}

export function identityStats(
  identities: RiverIdentity[],
  roomCount: number,
): IdentityStats {
  return {
    total: identities.length,
    rooms: roomCount,
    shared: identities.filter((identity) => identity.rooms.length > 1).length,
    keptOnly: identities.filter(
      (identity) => !identity.rooms.some((link) => link.isCurrent),
    ).length,
  }
}

export function filterIdentities(
  identities: RiverIdentity[],
  query: string,
): RiverIdentity[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return identities
  return identities.filter(
    (identity) =>
      identity.name.toLowerCase().includes(needle) ||
      identity.id.toLowerCase().includes(needle) ||
      identity.aliases.some((alias) => alias.toLowerCase().includes(needle)) ||
      identity.rooms.some(
        (room) =>
          room.roomName.toLowerCase().includes(needle) ||
          room.roomId.toLowerCase().includes(needle),
      ),
  )
}

export function shortIdentityId(id: string): string {
  if (id.length <= 12) return id
  return `${id.slice(0, 6)}…${id.slice(-6)}`
}

export function roomRoleLabel(link: IdentityRoomLink): string {
  const base =
    link.relation === 'owner'
      ? 'Owner'
      : link.relation === 'deputy'
        ? 'Deputy'
        : link.relation === 'newcomer'
          ? 'Newcomer'
          : link.relation === 'member'
            ? 'Member'
            : 'Not a member'
  return `${base} · ${link.isCurrent ? 'current' : 'kept'}`
}
