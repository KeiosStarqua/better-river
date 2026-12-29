import { useEffect, useState } from 'react'
import { BellIcon } from '@phosphor-icons/react'
import { Button } from '@better-river/ui/components/button'
import { Label } from '@better-river/ui/components/label'
import { Switch } from '@better-river/ui/components/switch'
import { toast } from 'sonner'
import {
  currentPermissionState,
  loadNotificationSettings,
  permissionNoticeText,
  requestNotificationPermission,
  saveNotificationSettings,
  showDesktopNotification,
  subscribeNotificationStatus,
  type NotificationPermissionState,
  type NotificationSettings,
} from '#/lib/notifications'
import { SectionCard } from './section-card'

type NotificationKey = keyof NotificationSettings

const NOTIFICATION_OPTIONS: {
  key: NotificationKey
  label: string
  description: string
}[] = [
  {
    key: 'mentions',
    label: 'Mentions',
    description: 'When someone mentions your handle in a room.',
  },
  {
    key: 'directMessages',
    label: 'Direct messages',
    description: 'New direct messages from other members.',
  },
  {
    key: 'roomInvites',
    label: 'Room invites',
    description: 'Invitations to private or invite-only rooms.',
  },
  {
    key: 'desktop',
    label: 'Desktop notifications',
    description: 'Show a desktop alert when Better River is in the background.',
  },
]

export function NotificationsSection() {
  const [prefs, setPrefs] = useState<NotificationSettings>(() =>
    loadNotificationSettings(),
  )
  const [permission, setPermission] = useState<NotificationPermissionState>(() =>
    currentPermissionState(),
  )

  useEffect(() => {
    setPermission(currentPermissionState())
    return subscribeNotificationStatus(setPermission)
  }, [])

  const update = (key: NotificationKey, checked: boolean) => {
    setPrefs((prev) => {
      const next = { ...prev, [key]: checked }
      saveNotificationSettings(next)
      if (key === 'desktop' && checked) {
        void requestNotificationPermission().then((status) => {
          if (status !== 'granted') {
            toast('Notifications still need permission in this browser.')
          }
        })
      }
      return next
    })
  }

  const canAskAgain =
    permission !== 'granted' &&
    permission !== 'denied' &&
    permission !== 'unsupported'

  return (
    <SectionCard
      id="notifications"
      title="Notifications"
      description="Choose which events should get your attention."
      icon={<BellIcon className="size-4" />}
    >
      <div className="divide-y divide-border rounded-lg border border-border bg-surface/30">
        {NOTIFICATION_OPTIONS.map((option) => {
          const id = `settings-notification-${option.key}`
          return (
            <div
              key={option.key}
              className="flex items-center justify-between gap-4 px-3 py-2.5"
            >
              <div className="min-w-0">
                <Label htmlFor={id} className="text-sm font-medium text-text">
                  {option.label}
                </Label>
                <p className="mt-0.5 text-xs text-text-muted">
                  {option.description}
                </p>
              </div>
              <Switch
                id={id}
                checked={prefs[option.key]}
                onCheckedChange={(checked) => update(option.key, checked)}
                data-testid={`settings-notification-${option.key}`}
              />
            </div>
          )
        })}
      </div>

      <div className="rounded-lg border border-border bg-surface/30 px-3 py-2.5">
        <p className="text-xs text-text-muted" data-testid="settings-notification-permission">
          {permissionNoticeText(permission)}
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {canAskAgain ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="settings-notification-enable"
              onClick={() => void requestNotificationPermission()}
            >
              Enable notifications
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="settings-notification-test"
            onClick={() => {
              showDesktopNotification({
                title: 'Better River',
                body: 'If you see this, notifications are working!',
                tag: 'test',
              })
              if (permission !== 'granted') {
                toast('Enable desktop notifications first.')
              }
            }}
          >
            Send test notification
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-md text-xs text-text-muted">
          These notification preferences are stored in this browser.
        </p>
        <Button
          type="button"
          variant="outline"
          data-testid="settings-notifications-save"
          onClick={() => {
            saveNotificationSettings(prefs)
            toast.success('Notification preferences saved')
          }}
        >
          Save preferences
        </Button>
      </div>
    </SectionCard>
  )
}
