import { GlobeIcon, LockIcon, TicketIcon, UsersIcon } from '@phosphor-icons/react'
import { Input } from '@better-river/ui/components/input'
import { Label } from '@better-river/ui/components/label'
import { Textarea } from '@better-river/ui/components/textarea'
import type { AdmissionPolicy, PrivacyMode } from '#/lib/types'
import { ChoiceCards, type ChoiceOption } from './choice-cards'

export interface RoomFormValues {
  name: string
  description: string
  topic: string
  privacy: PrivacyMode
  admission: AdmissionPolicy
  maxMembers: string
  listed: boolean
}

export interface RoomFormErrors {
  name?: string
  maxMembers?: string
}

export const EMPTY_ROOM_FORM: RoomFormValues = {
  name: '',
  description: '',
  topic: '',
  privacy: 'public',
  admission: 'open',
  maxMembers: '',
  listed: false,
}

export function validateRoomForm(values: RoomFormValues): RoomFormErrors {
  const errors: RoomFormErrors = {}
  const name = values.name.trim()
  if (!name) errors.name = 'Room name is required.'
  else if (name.length > 64) errors.name = 'Room name must be 64 characters or fewer.'

  const maxRaw = values.maxMembers.trim()
  if (maxRaw) {
    const parsed = Number(maxRaw)
    if (!/^\d+$/.test(maxRaw) || !Number.isFinite(parsed) || parsed < 2) {
      errors.maxMembers = 'Enter 2 or more, or leave blank for no limit.'
    }
  }
  return errors
}

const PRIVACY_OPTIONS: ChoiceOption<PrivacyMode>[] = [
  {
    value: 'public',
    label: 'Public',
    description: 'Anyone can find and read this room.',
    icon: <GlobeIcon size={14} aria-hidden="true" />,
  },
  {
    value: 'private',
    label: 'Private',
    description: 'Only invited members can find and read this room.',
    icon: <LockIcon size={14} aria-hidden="true" />,
  },
]

const ADMISSION_OPTIONS: ChoiceOption<AdmissionPolicy>[] = [
  {
    value: 'open',
    label: 'Open',
    description: 'Anyone can join by solving a proof-of-work puzzle.',
    icon: <UsersIcon size={14} aria-hidden="true" />,
  },
  {
    value: 'invite_only',
    label: 'Invite only',
    description: 'People need an invite code from a member.',
    icon: <TicketIcon size={14} aria-hidden="true" />,
  },
]

interface RoomFormFieldsProps {
  idPrefix: string
  values: RoomFormValues
  errors: RoomFormErrors
  onChange: (patch: Partial<RoomFormValues>) => void
  showTopic?: boolean
}

export function RoomFormFields({
  idPrefix,
  values,
  errors,
  onChange,
  showTopic = false,
}: RoomFormFieldsProps) {
  const nameId = `${idPrefix}-name`
  const nameErrorId = `${idPrefix}-name-error`
  const descriptionId = `${idPrefix}-description`
  const topicId = `${idPrefix}-topic`
  const maxId = `${idPrefix}-max-members`
  const maxErrorId = `${idPrefix}-max-members-error`

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor={nameId}>Room name</Label>
            <span
              className={[
                'text-xs tabular-nums',
                values.name.trim().length > 64 ? 'text-danger-text' : 'text-text-muted',
              ].join(' ')}
            >
              {values.name.trim().length}/64
            </span>
          </div>
          <Input
            id={nameId}
            value={values.name}
            onChange={(event) => onChange({ name: event.target.value })}
            placeholder="e.g. Design Lounge"
            autoComplete="off"
            aria-invalid={Boolean(errors.name)}
            aria-describedby={errors.name ? nameErrorId : undefined}
            data-testid={`${idPrefix}-name-input`}
          />
          {errors.name ? (
            <p id={nameErrorId} role="alert" className="text-xs text-danger-text">
              {errors.name}
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={descriptionId}>
            Description <span className="font-normal text-text-muted">(optional)</span>
          </Label>
          <Textarea
            id={descriptionId}
            value={values.description}
            onChange={(event) => onChange({ description: event.target.value })}
            placeholder="What is this room about?"
            rows={2}
            data-testid={`${idPrefix}-description-input`}
          />
        </div>

        {showTopic ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={topicId}>
              Topic <span className="font-normal text-text-muted">(optional)</span>
            </Label>
            <Input
              id={topicId}
              value={values.topic}
              onChange={(event) => onChange({ topic: event.target.value })}
              placeholder="A short note pinned at the top of the room"
              data-testid={`${idPrefix}-topic-input`}
            />
          </div>
        ) : null}
      </div>

      <div className="flex flex-col gap-4 border-t border-border/60 pt-5">
        <div className="flex flex-col gap-1.5">
          <span className="text-sm leading-none font-medium text-text">Privacy</span>
          <ChoiceCards
            name={`${idPrefix}-privacy`}
            label="Privacy"
            value={values.privacy}
            columns={2}
            options={PRIVACY_OPTIONS.map((option) => ({
              ...option,
              testId: `${idPrefix}-privacy-${option.value}`,
            }))}
            onChange={(privacy) => onChange({ privacy })}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-sm leading-none font-medium text-text">Who can join</span>
          <ChoiceCards
            name={`${idPrefix}-admission`}
            label="Who can join"
            value={values.admission}
            columns={2}
            options={ADMISSION_OPTIONS.map((option) => ({
              ...option,
              testId: `${idPrefix}-admission-${option.value}`,
            }))}
            onChange={(admission) => onChange({ admission })}
          />
          {values.privacy === 'public' && values.admission === 'open' ? (
            <p
              className="rounded-lg border border-border bg-surface/40 px-3 py-2 text-xs text-text-muted"
              data-testid={`${idPrefix}-open-admission-warning`}
            >
              Anyone can join by solving a small proof-of-work puzzle. You
              moderate them yourself (ban bad members); no moderator is set up
              for you. Newcomers stay limited until a member sponsors them.
            </p>
          ) : null}
        </div>

        {values.privacy === 'public' && values.admission !== 'invite_only' ? (
          <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-border bg-surface/30 p-3 transition-colors hover:border-border-hover has-[:checked]:border-link/50 has-[:checked]:bg-accent-soft has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring">
            <input
              type="checkbox"
              checked={values.listed}
              onChange={(event) => onChange({ listed: event.target.checked })}
              className="mt-0.5 size-4 shrink-0 accent-[var(--ring)]"
              data-testid={`${idPrefix}-list-in-discover-checkbox`}
            />
            <span className="min-w-0">
              <span className="block text-sm leading-tight font-medium text-text">
                List in Discover
              </span>
              <span
                className={`mt-1 block text-xs leading-relaxed ${
                  values.listed ? 'text-text-secondary' : 'text-text-muted'
                }`}
                data-testid={`${idPrefix}-list-in-discover-note`}
              >
                Once enabled, sharing the room link in River Lobby or another
                listed room lets Atlas pick it up.
              </span>
            </span>
          </label>
        ) : null}

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={maxId}>
            Maximum members <span className="font-normal text-text-muted">(optional)</span>
          </Label>
          <div className="flex items-center gap-3">
            <Input
              id={maxId}
              type="number"
              inputMode="numeric"
              min={2}
              step={1}
              value={values.maxMembers}
              onChange={(event) => onChange({ maxMembers: event.target.value })}
              placeholder="No limit"
              aria-invalid={Boolean(errors.maxMembers)}
              aria-describedby={errors.maxMembers ? maxErrorId : undefined}
              data-testid={`${idPrefix}-max-members-input`}
              className="max-w-32"
            />
            {!errors.maxMembers ? (
              <p className="text-xs text-text-muted">Leave blank for no limit.</p>
            ) : null}
          </div>
          {errors.maxMembers ? (
            <p id={maxErrorId} role="alert" className="text-xs text-danger-text">
              {errors.maxMembers}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  )
}
