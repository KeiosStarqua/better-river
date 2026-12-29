import {
  CopyIcon,
  DatabaseIcon,
  GlobeIcon,
  LockIcon,
  ShieldCheckIcon,
  UsersIcon,
} from '@phosphor-icons/react'
import { Button } from '@better-river/ui/components/button'
import { copyToClipboard } from '#/components/members/clipboard'
import { useAppStore } from '#/lib/store'
import { toast } from 'sonner'
import { SectionCard } from './section-card'

const PRIVACY_ITEMS = [
  {
    icon: LockIcon,
    title: 'End-to-end encrypted direct messages',
    description:
      'Direct messages are encrypted on your device and can only be read by you and the recipient.',
  },
  {
    icon: DatabaseIcon,
    title: 'Local-first storage',
    description:
      'Rooms, messages, and identities are cached on this device so Better River keeps working offline.',
  },
  {
    icon: GlobeIcon,
    title: 'Per-origin delegate storage',
    description:
      "Your chat delegate is scoped to this website's origin, keeping Better River separate from other River clients on the same node.",
  },
]

export function PrivacySection() {
  const store = useAppStore()

  const handleExport = async () => {
    const token = JSON.stringify(
      {
        displayName: store.identity.displayName,
        shortHandle: store.identity.shortHandle,
        avatarHue: store.identity.avatarHue,
      },
      null,
      2,
    )
    const ok = await copyToClipboard(token)
    if (ok) toast.success('Identity copied to clipboard')
    else toast.error('Could not copy identity')
  }

  return (
    <SectionCard
      id="privacy"
      title="Privacy & Security"
      description="How Better River keeps your conversations private."
      icon={<ShieldCheckIcon className="size-4" />}
    >
      <ul className="space-y-3">
        {PRIVACY_ITEMS.map((item) => {
          const ItemIcon = item.icon
          return (
            <li key={item.title} className="flex items-start gap-3">
              <span
                className="mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-surface text-text-secondary"
                aria-hidden="true"
              >
                <ItemIcon className="size-4" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium text-text">{item.title}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-text-muted">
                  {item.description}
                </p>
              </div>
            </li>
          )
        })}
      </ul>

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          className="gap-1.5"
          data-testid="settings-manage-identities"
          onClick={() => store.updateUi({ switchIdentityOpen: true })}
        >
          <UsersIcon className="size-4" aria-hidden="true" />
          Manage identities
        </Button>
        <Button
          type="button"
          variant="outline"
          className="gap-1.5"
          data-testid="settings-export-identity"
          onClick={handleExport}
        >
          <CopyIcon className="size-4" aria-hidden="true" />
          Export identity
        </Button>
      </div>
    </SectionCard>
  )
}
