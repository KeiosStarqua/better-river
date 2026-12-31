import { createFileRoute } from '@tanstack/react-router'
import { AboutSection } from '#/components/settings/about-section'
import { AppearanceSection } from '#/components/settings/appearance-section'
import { NetworkSection } from '#/components/settings/network-section'
import { NotificationsSection } from '#/components/settings/notifications-section'
import { PrivacySection } from '#/components/settings/privacy-section'
import { ProfileSection } from '#/components/settings/profile-section'
import { RecoverySection } from '#/components/settings/recovery-section'
import { TranslationSection } from '#/components/settings/translation-section'

export const Route = createFileRoute('/settings')({
  component: SettingsPage,
})

function SettingsPage() {
  return (
    <div className="h-full overflow-y-auto" data-testid="settings-page">
      <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 lg:py-10">
        <header className="mb-6">
          <h1 className="text-2xl font-bold tracking-tight text-text">
            Settings
          </h1>
          <p className="mt-1 text-sm text-text-muted">
            Manage your profile, appearance, notifications, and connection to the
            local node.
          </p>
        </header>

        <div className="space-y-5">
          <ProfileSection />
          <AppearanceSection />
          <NotificationsSection />
          <TranslationSection />
          <PrivacySection />
          <NetworkSection />
          <RecoverySection />
          <AboutSection />
        </div>
      </div>
    </div>
  )
}
