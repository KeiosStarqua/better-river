import { useEffect, useState, type FormEvent } from 'react'
import { CopyIcon, PlusIcon, UploadSimpleIcon, UsersIcon } from '@phosphor-icons/react'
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
import { useAppStore } from '#/lib/store'
import { toast } from 'sonner'
import { copyToClipboard } from './clipboard'
import { MemberAvatar } from './member-avatar'

export function SwitchIdentityModal() {
  const store = useAppStore()
  const open = store.ui.switchIdentityOpen

  const [busy, setBusy] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState(store.identity.displayName)
  const [renameError, setRenameError] = useState<string | null>(null)
  const [newName, setNewName] = useState('')
  const [newNameError, setNewNameError] = useState<string | null>(null)
  const [importRaw, setImportRaw] = useState('')
  const [importError, setImportError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [exportToken, setExportToken] = useState<string | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)
  const [exportLoading, setExportLoading] = useState(false)

  useEffect(() => {
    setRenameValue(store.identity.displayName)
    setRenameError(null)
  }, [store.identity.id, store.identity.displayName])

  useEffect(() => {
    if (!open) return
    setError(null)
    setNotice(null)
    setRenameError(null)
    setNewNameError(null)
    setImportError(null)
    void store.refreshIdentities()
    // Only reload when the dialog opens; store methods are stable callbacks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setExportToken(null)
    setExportError(null)
    setExportLoading(true)
    store
      .exportIdentity()
      .then((token) => {
        if (!cancelled) setExportToken(token)
      })
      .catch((err) => {
        if (!cancelled) {
          setExportError(err instanceof Error ? err.message : String(err))
        }
      })
      .finally(() => {
        if (!cancelled) setExportLoading(false)
      })
    return () => {
      cancelled = true
    }
    // Reload the token when the current identity (id or name) changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, store.identity.id, store.identity.displayName])

  const close = () => {
    if (busy) return
    store.updateUi({ switchIdentityOpen: false })
  }

  const handleSwitch = async (identityId: string, displayName: string) => {
    if (busy) return
    setBusy(`switch:${identityId}`)
    setError(null)
    const err = await store.switchIdentity(identityId)
    if (err) {
      setError(err)
    } else {
      toast.success(`Switched to ${displayName}`)
      setBusy(null)
      store.updateUi({ switchIdentityOpen: false })
      return
    }
    setBusy(null)
  }

  const handleRename = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    const value = renameValue.trim()
    if (!value) {
      setRenameError('Display name cannot be empty.')
      return
    }
    setBusy('rename')
    setRenameError(null)
    const err = await store.renameIdentity(value)
    if (err) {
      setRenameError(err)
    } else {
      setRenameValue(value)
      setNotice('Display name updated.')
      toast.success('Display name updated')
    }
    setBusy(null)
  }

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    const value = newName.trim()
    setBusy('create')
    setNewNameError(null)
    const err = await store.createIdentity(value)
    if (err) {
      setNewNameError(err)
    } else {
      setNewName('')
      setNotice(
        value
          ? `Created ${value}. You're now using it in this room.`
          : "Created a new identity with a generated name. You're now using it in this room.",
      )
      toast.success(value ? `Created identity ${value}` : 'Created a new identity')
    }
    setBusy(null)
  }

  const handleCopyExport = async () => {
    if (!exportToken) return
    const ok = await copyToClipboard(exportToken)
    if (ok) toast.success('Copied to clipboard')
    else toast.error('Could not copy to clipboard')
  }

  const handleImport = async () => {
    if (busy) return
    if (!importRaw.trim()) {
      setImportError('Paste an identity token to import.')
      return
    }
    setBusy('import')
    setImportError(null)
    const err = await store.importIdentity(importRaw)
    if (err) {
      setImportError(err)
    } else {
      setImportRaw('')
      setNotice('Identity imported.')
      toast.success('Identity imported')
    }
    setBusy(null)
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close()
      }}
    >
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg"
        data-testid="switch-identity-modal"
      >
        <DialogHeader>
          <DialogTitle>Switch identity</DialogTitle>
          <DialogDescription>
            Switch between identities in this room, rename the current one, or
            move an identity between devices. Your identity is separate in every
            room.
          </DialogDescription>
        </DialogHeader>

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
              const current = identity.id === store.identity.id
              const rowBusy = busy === `switch:${identity.id}`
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
                    <p className="flex items-center gap-1.5 text-sm font-medium text-text">
                      <span className="truncate">{identity.displayName}</span>
                      {current ? (
                        <Badge
                          variant="secondary"
                          className="h-4 shrink-0 px-1.5 text-[10px]"
                        >
                          Current
                        </Badge>
                      ) : null}
                      {!current && identity.isMember === false ? (
                        <Badge
                          variant="outline"
                          className="h-4 shrink-0 px-1.5 text-[10px] text-warning-text"
                        >
                          Not a member
                        </Badge>
                      ) : null}
                    </p>
                    <p className="truncate text-xs text-text-muted">
                      @{identity.shortHandle}
                    </p>
                  </div>
                  {!current ? (
                    <Button
                      variant="outline"
                      size="sm"
                      data-testid={`switch-identity-${identity.id}`}
                      disabled={busy !== null}
                      onClick={() => void handleSwitch(identity.id, identity.displayName)}
                    >
                      {rowBusy ? 'Switching…' : 'Switch'}
                    </Button>
                  ) : null}
                </div>
              )
            })}
          </div>
          {store.identities.length <= 1 ? (
            <p data-testid="identity-switcher-empty" className="text-xs text-text-muted">
              You only have one identity in this room. Create a new identity or
              import an identity token to add another one. Your current identity
              stays saved, so you can switch back.
            </p>
          ) : null}
        </section>

        {error ? (
          <p
            role="alert"
            data-testid="identity-switcher-error"
            className="rounded-lg bg-error-bg px-3 py-2 text-xs text-danger-text"
          >
            {error}
          </p>
        ) : null}
        {notice ? (
          <p
            role="status"
            data-testid="identity-switcher-notice"
            className="rounded-lg bg-success-bg px-3 py-2 text-xs text-success-text"
          >
            {notice}
          </p>
        ) : null}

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
              aria-invalid={renameError ? true : undefined}
              aria-describedby={renameError ? 'rename-identity-error' : undefined}
              data-testid="rename-identity-input"
              className="sm:flex-1"
            />
            <Button
              type="submit"
              data-testid="rename-identity-save"
              disabled={busy !== null}
              className="sm:shrink-0"
            >
              Save
            </Button>
          </div>
          {renameError ? (
            <p
              id="rename-identity-error"
              role="alert"
              className="text-xs text-danger-text"
            >
              {renameError}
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
              placeholder="Leave empty to generate a name"
              aria-invalid={newNameError ? true : undefined}
              aria-describedby={newNameError ? 'new-identity-error' : undefined}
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
              {busy === 'create' ? 'Creating…' : 'Create'}
            </Button>
          </div>
          {newNameError ? (
            <p
              id="new-identity-error"
              role="alert"
              className="text-xs text-danger-text"
            >
              {newNameError}
            </p>
          ) : null}
        </form>

        <Separator />

        <section aria-labelledby="export-import-heading" className="space-y-3">
          <h3
            id="export-import-heading"
            className="text-xs font-semibold uppercase tracking-wide text-text-muted"
          >
            Export / Import identity
          </h3>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label
                htmlFor="export-identity-token"
                className="text-xs font-medium text-text-muted"
              >
                Back up current identity
              </Label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5"
                data-testid="export-identity-copy"
                disabled={!exportToken}
                onClick={() => void handleCopyExport()}
              >
                <CopyIcon className="size-3.5" aria-hidden="true" />
                Copy
              </Button>
            </div>
            {exportLoading ? (
              <p className="text-xs text-text-muted">Preparing identity token…</p>
            ) : exportError ? (
              <p role="alert" data-testid="export-identity-error" className="text-xs text-danger-text">
                {exportError}
              </p>
            ) : (
              <Textarea
                id="export-identity-token"
                readOnly
                value={exportToken ?? ''}
                rows={4}
                data-testid="export-identity-token"
                className="min-h-0 resize-none font-mono text-xs"
              />
            )}
            <p className="text-xs text-text-muted">
              This token contains your private key for this room. Treat it like a
              password and do not share it publicly.
            </p>
          </div>

          <div className="space-y-1.5">
            <Label
              htmlFor="import-identity-input"
              className="text-xs font-medium text-text-muted"
            >
              Import identity
            </Label>
            <Textarea
              id="import-identity-input"
              value={importRaw}
              onChange={(event) => {
                setImportRaw(event.target.value)
                if (importError) setImportError(null)
              }}
              placeholder="-----BEGIN RIVER IDENTITY-----"
              rows={3}
              data-testid="import-identity-input"
              aria-invalid={importError ? true : undefined}
              aria-describedby={importError ? 'import-identity-error' : undefined}
              className="min-h-0 resize-none font-mono text-xs"
            />
            {importError ? (
              <p
                id="import-identity-error"
                role="alert"
                className="text-xs text-danger-text"
              >
                {importError}
              </p>
            ) : null}
            <div className="flex justify-end">
              <Button
                type="button"
                variant="outline"
                disabled={busy !== null}
                className="gap-1.5"
                data-testid="import-identity-button"
                onClick={() => void handleImport()}
              >
                <UploadSimpleIcon className="size-4" aria-hidden="true" />
                {busy === 'import' ? 'Importing…' : 'Import identity'}
              </Button>
            </div>
          </div>
        </section>
      </DialogContent>
    </Dialog>
  )
}
