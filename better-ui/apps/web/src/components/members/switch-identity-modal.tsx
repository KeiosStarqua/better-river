import { useEffect, useState, type FormEvent } from 'react'
import {
  CopyIcon,
  PlusIcon,
  UploadSimpleIcon,
  UserPlusIcon,
  UsersIcon,
  WarningCircleIcon,
} from '@phosphor-icons/react'
import { Badge } from '@better-river/ui/components/badge'
import { Button } from '@better-river/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@better-river/ui/components/dialog'
import { Input } from '@better-river/ui/components/input'
import { Label } from '@better-river/ui/components/label'
import { Separator } from '@better-river/ui/components/separator'
import { Textarea } from '@better-river/ui/components/textarea'
import { cn } from '@better-river/ui/lib/utils'
import { NAME_TAKEN_REFUSAL, nameRefused } from '#/lib/name-collision'
import { useAppStore } from '#/lib/store'
import type { BridgeIdentityPreview } from '#/lib/types'
import { toast } from 'sonner'
import { copyToClipboard } from './clipboard'
import { MemberAvatar } from './member-avatar'

function parseTokenError(err: unknown): string {
  if (err instanceof Error) return err.message
  return String(err)
}

export function SwitchIdentityModal() {
  const store = useAppStore()
  const open = store.ui.switchIdentityOpen

  const [renameValue, setRenameValue] = useState(store.identity.displayName)
  const [renameError, setRenameError] = useState<string | null>(null)
  const [newName, setNewName] = useState('')
  const [newNameError, setNewNameError] = useState<string | null>(null)
  const [importRaw, setImportRaw] = useState('')
  const [importError, setImportError] = useState<string | null>(null)
  const [exportToken, setExportToken] = useState<string | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [pendingImport, setPendingImport] = useState<{
    token: string
    preview: BridgeIdentityPreview
  } | null>(null)

  useEffect(() => {
    setRenameValue(store.identity.displayName)
    setRenameError(null)
  }, [store.identity.id, store.identity.displayName])

  useEffect(() => {
    if (!open) {
      setRenameError(null)
      setNewNameError(null)
      setImportError(null)
      setPendingImport(null)
      setBusy(null)
      return
    }
    let cancelled = false
    setExportToken(null)
    setExportError(null)
    void store
      .exportIdentity()
      .then((token) => {
        if (cancelled) return
        if (token) setExportToken(token)
        else setExportError('Could not export this identity right now.')
      })
      .catch((err) => {
        if (cancelled) return
        setExportError(parseTokenError(err))
      })
    return () => {
      cancelled = true
    }
    // Export once per open + current identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, store.identity.id])

  const activeMembers = store.activeRoomId
    ? (store.membersByRoom[store.activeRoomId] ?? [])
    : []
  const liveRenameTaken =
    renameValue.trim().length > 0 &&
    nameRefused(renameValue.trim(), store.identity.id, activeMembers)
  const liveCreateTaken =
    newName.trim().length > 0 &&
    nameRefused(newName.trim(), null, activeMembers)
  const shownRenameError = liveRenameTaken ? NAME_TAKEN_REFUSAL : renameError
  const shownCreateError = liveCreateTaken ? NAME_TAKEN_REFUSAL : newNameError

  const close = () => store.updateUi({ switchIdentityOpen: false })

  const handleSwitch = async (identityId: string, displayName: string) => {
    setBusy(identityId)
    const ok = await store.switchIdentity(identityId)
    setBusy(null)
    if (!ok) return
    toast.success(`Switched to ${displayName}`)
    close()
  }

  const handleInvite = async (identityId: string, displayName: string) => {
    setBusy(identityId)
    const ok = await store.inviteIdentity(identityId)
    setBusy(null)
    if (!ok) return
    toast.success(`Invited ${displayName} to the room`)
  }

  const handleRename = async (event: FormEvent) => {
    event.preventDefault()
    const value = renameValue.trim()
    if (!value) {
      setRenameError('Display name cannot be empty.')
      return
    }
    if (liveRenameTaken) {
      setRenameError(NAME_TAKEN_REFUSAL)
      return
    }
    setRenameError(null)
    setBusy('rename')
    const err = await store.renameIdentity(value)
    setBusy(null)
    if (err) {
      setRenameError(err)
      return
    }
    setRenameValue(value)
    toast.success('Display name updated')
  }

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault()
    const value = newName.trim()
    if (value && nameRefused(value, null, activeMembers)) {
      setNewNameError(NAME_TAKEN_REFUSAL)
      return
    }
    setNewNameError(null)
    setBusy('create')
    const created = await store.createIdentity(value || undefined)
    setBusy(null)
    if (!created) {
      setNewNameError('Could not create a new identity in this room.')
      return
    }
    setNewName('')
    toast.success(`Created identity ${created}`)
  }

  const handleCopyExport = async () => {
    if (!exportToken) return
    const ok = await copyToClipboard(exportToken)
    if (ok) toast.success('Copied to clipboard')
    else toast.error('Could not copy to clipboard')
  }

  const finishImport = async (token: string) => {
    setBusy('import')
    const roomId = await store.importIdentity(token)
    setBusy(null)
    if (!roomId) {
      setImportError('Could not import this identity.')
      return
    }
    setPendingImport(null)
    setImportRaw('')
    toast.success('Identity imported')
    close()
  }

  const handleImport = async () => {
    setImportError(null)
    if (!importRaw.trim()) {
      setImportError('Paste an identity token.')
      return
    }
    let preview: BridgeIdentityPreview
    try {
      preview = await store.previewIdentityToken(importRaw)
    } catch (err) {
      setImportError(parseTokenError(err))
      return
    }
    if (store.rooms.some((room) => room.id === preview.roomId)) {
      setPendingImport({ token: importRaw, preview })
      return
    }
    await finishImport(importRaw)
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close()
      }}
    >
      <DialogContent
        className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg"
        data-testid="switch-identity-modal"
      >
        <DialogHeader className="shrink-0 gap-1.5 border-b border-border/60 pb-4 pl-5 pr-12 pt-5">
          <DialogTitle className="text-lg font-bold tracking-[-0.01em]">
            Switch identity
          </DialogTitle>
          <DialogDescription className="text-sm leading-relaxed text-text-muted">
            Switch between identities in this room, rename the current one, or
            back up and move an identity between devices.
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <section aria-labelledby="identities-heading" className="space-y-2">
            <h3
              id="identities-heading"
              className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-text-muted"
            >
              <UsersIcon className="size-3.5" aria-hidden="true" />
              Your identities
            </h3>
            <div className="space-y-1.5">
              {store.identities.map((identity) => {
                const current = identity.isCurrent || identity.id === store.identity.id
                return (
                  <div
                    key={identity.id}
                    data-testid={`identity-item-${identity.id}`}
                    className={cn(
                      'flex items-center gap-2.5 rounded-lg border px-2.5 py-2',
                      current
                        ? 'border-link/40 bg-accent-soft'
                        : 'border-border bg-surface/30',
                    )}
                  >
                    <MemberAvatar
                      name={identity.displayName}
                      hue={identity.avatarHue}
                      size="md"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-text">
                        <span className="truncate">{identity.displayName}</span>
                        {current ? (
                          <Badge
                            variant="secondary"
                            className="h-4 shrink-0 px-1.5 text-[11px]"
                          >
                            Current
                          </Badge>
                        ) : null}
                        {!identity.isMember ? (
                          <Badge
                            variant="outline"
                            className="h-4 shrink-0 px-1.5 text-[11px] text-warning-text"
                            data-testid={`identity-not-member-${identity.id}`}
                          >
                            Not in room
                          </Badge>
                        ) : null}
                      </p>
                      <p className="truncate text-xs text-text-muted">
                        @{identity.shortHandle}
                      </p>
                    </div>
                    {!current ? (
                      <div className="flex shrink-0 items-center gap-1.5">
                        {!identity.isMember ? (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={busy !== null}
                            className="gap-1.5"
                            data-testid={`invite-identity-${identity.id}`}
                            onClick={() =>
                              void handleInvite(identity.id, identity.displayName)
                            }
                          >
                            <UserPlusIcon className="size-3.5" aria-hidden="true" />
                            {busy === identity.id ? 'Inviting…' : 'Invite'}
                          </Button>
                        ) : null}
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busy !== null}
                          data-testid={`switch-identity-${identity.id}`}
                          onClick={() =>
                            void handleSwitch(identity.id, identity.displayName)
                          }
                        >
                          Switch
                        </Button>
                      </div>
                    ) : null}
                  </div>
                )
              })}
            </div>
          </section>

          <Separator />

          <form onSubmit={handleRename} className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">
              Rename current identity
            </h3>
            <Label
              htmlFor="rename-identity-input"
              className="text-xs font-medium text-text-muted"
            >
              Display name
            </Label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                id="rename-identity-input"
                value={renameValue}
                onChange={(event) => {
                  setRenameValue(event.target.value)
                  if (renameError) setRenameError(null)
                }}
                aria-invalid={shownRenameError ? true : undefined}
                aria-describedby={shownRenameError ? 'rename-identity-error' : undefined}
                data-testid="rename-identity-input"
                className="sm:flex-1"
              />
              <Button
                type="submit"
                disabled={busy !== null}
                data-testid="rename-identity-save"
                className="sm:shrink-0"
              >
                Save
              </Button>
            </div>
            {shownRenameError ? (
              <p
                id="rename-identity-error"
                data-testid="rename-identity-taken-error"
                role="alert"
                className="text-xs text-danger-text"
              >
                {shownRenameError}
              </p>
            ) : null}
          </form>

          <Separator />

          <form onSubmit={handleCreate} className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">
              Create a new identity
            </h3>
            <Label
              htmlFor="new-identity-name-input"
              className="text-xs font-medium text-text-muted"
            >
              Display name (optional)
            </Label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                id="new-identity-name-input"
                value={newName}
                onChange={(event) => {
                  setNewName(event.target.value)
                  if (newNameError) setNewNameError(null)
                }}
                placeholder="Leave blank for a generated name"
                aria-invalid={shownCreateError ? true : undefined}
                aria-describedby={shownCreateError ? 'new-identity-error' : undefined}
                data-testid="new-identity-name-input"
                className="sm:flex-1"
              />
              <Button
                type="submit"
                variant="secondary"
                disabled={busy !== null}
                className="gap-1.5 sm:shrink-0"
                data-testid="create-identity-button"
              >
                <PlusIcon className="size-4" aria-hidden="true" />
                Create
              </Button>
            </div>
            {shownCreateError ? (
              <p
                id="new-identity-error"
                data-testid="new-identity-taken-error"
                role="alert"
                className="text-xs text-danger-text"
              >
                {shownCreateError}
              </p>
            ) : null}
            <p className="text-xs text-text-muted">
              Creates a fresh key invited by your current identity and switches to
              it. You can switch back afterwards.
            </p>
          </form>

          <Separator />

          <section
            aria-labelledby="export-import-heading"
            className="space-y-3"
          >
            <h3
              id="export-import-heading"
              className="text-xs font-semibold uppercase tracking-wide text-text-muted"
            >
              Back up / Import identity
            </h3>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label
                  htmlFor="export-identity-token"
                  className="text-xs font-medium text-text-muted"
                >
                  Exported identity
                </Label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!exportToken}
                  className="gap-1.5"
                  data-testid="export-identity-copy"
                  onClick={handleCopyExport}
                >
                  <CopyIcon className="size-3.5" aria-hidden="true" />
                  Copy
                </Button>
              </div>
              {exportToken ? (
                <>
                  <p
                    className="flex gap-2 rounded-lg border border-border bg-warning-bg px-3 py-2 text-xs text-warning-text"
                    data-testid="export-identity-explainer"
                  >
                    <WarningCircleIcon
                      className="mt-0.5 size-3.5 shrink-0"
                      aria-hidden="true"
                    />
                    This token contains your private key. Treat it like a password
                    and do not share it publicly.
                  </p>
                  <Textarea
                    id="export-identity-token"
                    readOnly
                    value={exportToken}
                    data-testid="export-identity-token"
                    className="field-sizing-fixed h-28 resize-none overflow-y-auto font-mono text-xs leading-relaxed"
                  />
                </>
              ) : (
                <p
                  className="rounded-lg border border-border bg-surface/40 px-3 py-2 text-xs text-text-muted"
                  data-testid={exportError ? 'export-identity-refused' : undefined}
                >
                  {exportError ?? 'Generating export token…'}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label
                  htmlFor="import-identity-input"
                  className="text-xs font-medium text-text-muted"
                >
                  Import identity
                </Label>
                {!pendingImport ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="gap-1.5"
                    disabled={busy !== null}
                    data-testid="import-identity-button"
                    onClick={() => void handleImport()}
                  >
                    <UploadSimpleIcon className="size-3.5" aria-hidden="true" />
                    Import identity
                  </Button>
                ) : null}
              </div>
              <Textarea
                id="import-identity-input"
                value={importRaw}
                onChange={(event) => {
                  setImportRaw(event.target.value)
                  if (importError) setImportError(null)
                  if (pendingImport) setPendingImport(null)
                }}
                placeholder="Paste an identity token"
                data-testid="import-identity-input"
                aria-invalid={importError ? true : undefined}
                aria-describedby={importError ? 'import-identity-error' : undefined}
                className="field-sizing-fixed h-28 resize-none overflow-y-auto font-mono text-xs leading-relaxed"
              />
              {importError ? (
                <p
                  id="import-identity-error"
                  role="alert"
                  className="text-xs text-danger-text"
                  data-testid="import-identity-error"
                >
                  {importError}
                </p>
              ) : null}
              {pendingImport ? (
                <div
                  className="space-y-2 rounded-lg border border-border bg-surface/40 p-3 text-xs"
                  data-testid="import-identity-confirm"
                >
                  <p className="text-text">
                    This token replaces the identity stored for{' '}
                    <span className="font-medium">
                      {pendingImport.preview.roomName ??
                        pendingImport.preview.roomId}
                    </span>{' '}
                    with{' '}
                    <span className="font-medium">
                      {pendingImport.preview.displayName}
                    </span>
                    . Your current identity is saved first so you can switch back.
                  </p>
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy !== null}
                      data-testid="import-identity-cancel"
                      onClick={() => setPendingImport(null)}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={busy !== null}
                      data-testid="import-identity-replace"
                      onClick={() => void finishImport(pendingImport.token)}
                    >
                      Replace identity
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  )
}
