import { useEffect, useState, type FormEvent } from 'react'
import { UserIcon } from '@phosphor-icons/react'
import { Badge } from '@better-river/ui/components/badge'
import { Button } from '@better-river/ui/components/button'
import { Input } from '@better-river/ui/components/input'
import { Label } from '@better-river/ui/components/label'
import { MemberAvatar } from '#/components/members/member-avatar'
import { NAME_TAKEN_REFUSAL, nameRefused } from '#/lib/name-collision'
import { useAppStore } from '#/lib/store'
import { toast } from 'sonner'
import { SectionCard } from './section-card'

export function ProfileSection() {
  const store = useAppStore()
  const [displayName, setDisplayName] = useState(store.identity.displayName)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setDisplayName(store.identity.displayName)
    setError(null)
  }, [store.identity.id, store.identity.displayName])

  const activeRoom = store.rooms.find((room) => room.id === store.activeRoomId)
  const activeMembers = store.activeRoomId
    ? (store.membersByRoom[store.activeRoomId] ?? [])
    : []
  const trimmedName = displayName.trim()
  const liveTaken =
    trimmedName.length > 0 &&
    nameRefused(trimmedName, store.identity.id, activeMembers)
  const shownError = liveTaken ? NAME_TAKEN_REFUSAL : error

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    const value = displayName.trim()
    if (!value) {
      setError('Display name cannot be empty.')
      return
    }
    if (liveTaken) {
      setError(NAME_TAKEN_REFUSAL)
      return
    }
    setError(null)
    const err = await store.renameIdentity(value)
    if (err) {
      setError(err)
      return
    }
    setDisplayName(value)
    toast.success('Display name updated')
  }
  return (
    <SectionCard
      id="profile"
      title="Profile"
      description={
        activeRoom
          ? `How you appear in ${activeRoom.name}. Each room has its own identity and nickname.`
          : 'How you appear in rooms. Each room has its own identity and nickname.'
      }
      icon={<UserIcon className="size-4" />}
    >
      <div className="flex items-center gap-3 rounded-lg border border-border bg-surface/40 p-3">
        <MemberAvatar
          name={store.identity.displayName}
          hue={store.identity.avatarHue}
          size="lg"
        />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-sm font-medium text-text">
            <span className="truncate">{store.identity.displayName}</span>
            {store.identity.isOwner ? (
              <Badge variant="secondary" className="h-4 shrink-0 px-1.5 text-[11px]">
                Owner
              </Badge>
            ) : null}
          </p>
          <p className="truncate text-xs text-text-muted">
            @{store.identity.shortHandle}
          </p>
        </div>
        <Badge variant="outline" className="hidden shrink-0 sm:inline-flex">
          {activeRoom ? 'Room identity' : 'Local identity'}
        </Badge>
      </div>

      <form onSubmit={(event) => void handleSubmit(event)} className="space-y-2">
        <Label
          htmlFor="settings-display-name"
          className="text-xs font-medium text-text-muted"
        >
          Display name
        </Label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            id="settings-display-name"
            value={displayName}
            onChange={(event) => {
              setDisplayName(event.target.value)
              if (error) setError(null)
            }}
            aria-invalid={shownError ? true : undefined}
            aria-describedby={shownError ? 'settings-display-name-error' : undefined}
            data-testid="settings-display-name-input"
            className="sm:flex-1"
          />
          <Button
            type="submit"
            data-testid="settings-profile-save"
            className="sm:shrink-0"
          >
            Save
          </Button>
        </div>
        {shownError ? (
          <p
            id="settings-display-name-error"
            data-testid="nickname-taken-error"
            role="alert"
            className="text-xs text-danger-text"
          >
            {shownError}
          </p>
        ) : null}
        <p className="text-xs text-text-muted">
          Your identity is stored in this browser and is not sent to a server.
        </p>
      </form>
    </SectionCard>
  )
}
