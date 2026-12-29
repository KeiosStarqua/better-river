import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  CopyIcon,
  PlusIcon,
  UploadSimpleIcon,
  UsersIcon,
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
import { useAppStore } from '#/lib/store'
import { toast } from 'sonner'
import { copyToClipboard } from './clipboard'
import { MemberAvatar } from './member-avatar'

function parseIdentity(raw: string): { displayName: string } | null {
  try {
    const data: unknown = JSON.parse(raw)
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      const displayName = (data as { displayName?: unknown }).displayName
      if (typeof displayName === 'string' && displayName.trim().length > 0) {
        return { displayName: displayName.trim() }
      }
    }
  } catch {
    return null
  }
  return null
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

  useEffect(() => {
    setRenameValue(store.identity.displayName)
    setRenameError(null)
  }, [store.identity.id, store.identity.displayName])

  useEffect(() => {
    if (!open) {
      setRenameError(null)
      setNewNameError(null)
      setImportError(null)
    }
  }, [open])

  const exportToken = useMemo(
    () =>
      JSON.stringify(
        {
          displayName: store.identity.displayName,
          shortHandle: store.identity.shortHandle,
          avatarHue: store.identity.avatarHue,
        },
        null,
        2,
      ),
    [
      store.identity.displayName,
      store.identity.shortHandle,
      store.identity.avatarHue,
    ],
  )

  const close = () => store.updateUi({ switchIdentityOpen: false })

  const handleSwitch = (identityId: string, displayName: string) => {
    store.switchIdentity(identityId)
    toast.success(`Switched to ${displayName}`)
    close()
  }

  const handleRename = (event: FormEvent) => {
    event.preventDefault()
    const value = renameValue.trim()
    if (!value) {
      setRenameError('Display name cannot be empty.')
      return
    }
    setRenameError(null)
    store.renameIdentity(value)
    setRenameValue(value)
    toast.success('Display name updated')
  }

  const handleCreate = (event: FormEvent) => {
    event.preventDefault()
    const value = newName.trim()
    if (!value) {
      setNewNameError('Enter a display name.')
      return
    }
    setNewNameError(null)
    store.createIdentity(value)
    setNewName('')
    toast.success(`Created identity ${value}`)
  }

  const handleCopyExport = async () => {
    const ok = await copyToClipboard(exportToken)
    if (ok) toast.success('Copied to clipboard')
    else toast.error('Could not copy to clipboard')
  }

  const handleImport = () => {
    const parsed = parseIdentity(importRaw)
    if (!parsed) {
      setImportError('Invalid identity file.')
      return
    }
    setImportError(null)
    store.createIdentity(parsed.displayName)
    setImportRaw('')
    toast.success('Identity imported')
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
            Switch between identities, rename the current one, or move an
            identity between devices.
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
                      onClick={() => handleSwitch(identity.id, identity.displayName)}
                    >
                      Switch
                    </Button>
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
              aria-invalid={renameError ? true : undefined}
              aria-describedby={renameError ? 'rename-identity-error' : undefined}
              data-testid="rename-identity-input"
              className="sm:flex-1"
            />
            <Button
              type="submit"
              data-testid="rename-identity-save"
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
            Display name
          </Label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              id="new-identity-name-input"
              value={newName}
              onChange={(event) => {
                setNewName(event.target.value)
                if (newNameError) setNewNameError(null)
              }}
              placeholder="e.g. Work account"
              aria-invalid={newNameError ? true : undefined}
              aria-describedby={newNameError ? 'new-identity-error' : undefined}
              data-testid="new-identity-name-input"
              className="sm:flex-1"
            />
            <Button
              type="submit"
              variant="secondary"
              className="gap-1.5 sm:shrink-0"
              data-testid="create-identity-button"
            >
              <PlusIcon className="size-4" aria-hidden="true" />
              Create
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

        <section
          aria-labelledby="export-import-heading"
          className="space-y-3"
        >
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
                Exported identity
              </Label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5"
                data-testid="export-identity-copy"
                onClick={handleCopyExport}
              >
                <CopyIcon className="size-3.5" aria-hidden="true" />
                Copy
              </Button>
            </div>
            <Textarea
              id="export-identity-token"
              readOnly
              value={exportToken}
              rows={4}
              data-testid="export-identity-token"
              className="min-h-0 resize-none font-mono text-xs"
            />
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
              placeholder='{"displayName":"Your name"}'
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
                className="gap-1.5"
                data-testid="import-identity-button"
                onClick={handleImport}
              >
                <UploadSimpleIcon className="size-4" aria-hidden="true" />
                Import identity
              </Button>
            </div>
          </div>

          <p className="text-xs text-text-muted">
            The exported token only carries your public profile in this mock
            client. Importing a token creates and switches to a new identity on
            this device.
          </p>
        </section>
      </DialogContent>
    </Dialog>
  )
}
