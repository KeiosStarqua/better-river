import { useState } from 'react'
import { ArrowsClockwiseIcon, GlobeIcon } from '@phosphor-icons/react'
import { StatusDot } from '@better-river/ui/components/arc/status-dot/status-dot'
import { Button } from '@better-river/ui/components/button'
import { Input } from '@better-river/ui/components/input'
import { Label } from '@better-river/ui/components/label'
import { cn } from '@better-river/ui/lib/utils'
import { connectToNode } from '@better-river/client'
import { useAppStore } from '#/lib/store'
import type { SyncStatus } from '#/lib/types'
import { toast } from 'sonner'
import { SectionCard } from './section-card'

const STATUS_MAP: Record<
  SyncStatus,
  {
    status: string
    label: string
    tone?: 'success' | 'info' | 'warning' | 'danger' | 'neutral'
    shape?: 'dot' | 'ring' | 'bar' | 'moon' | 'diamond'
  }
> = {
  connected: { status: 'online', label: 'Connected' },
  connecting: { status: 'connecting', label: 'Connecting…', tone: 'info', shape: 'diamond' },
  disconnected: { status: 'offline', label: 'Disconnected' },
  error: { status: 'degraded', label: 'Connection error', tone: 'danger', shape: 'diamond' },
}

export function NetworkSection() {
  const store = useAppStore()
  const [reconnecting, setReconnecting] = useState(false)
  const connecting = reconnecting || store.connectionStatus === 'connecting'
  const status = STATUS_MAP[store.connectionStatus]

  const handleReconnect = async () => {
    if (connecting) return
    setReconnecting(true)
    try {
      await connectToNode()
      toast.success('Reconnected to local node')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error))
    } finally {
      setReconnecting(false)
    }
  }

  return (
    <SectionCard
      id="network"
      title="Network & connection"
      description="Connection to your local Freenet node."
      icon={<GlobeIcon className="size-4" />}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface/30 px-3 py-2.5">
        <StatusDot
          status={status.status}
          label={status.label}
          tone={status.tone}
          shape={status.shape}
          pulse={connecting}
          size="md"
          showLabel
          announce
        />
        <Button
          type="button"
          variant="outline"
          className="gap-1.5"
          data-testid="settings-reconnect-button"
          disabled={connecting}
          onClick={handleReconnect}
        >
          <ArrowsClockwiseIcon
            className={cn('size-4', connecting && 'animate-spin')}
            aria-hidden="true"
          />
          {connecting ? 'Reconnecting…' : 'Reconnect'}
        </Button>
      </div>

      <div className="space-y-1.5">
        <Label
          htmlFor="settings-node-gateway"
          className="text-xs font-medium text-text-muted"
        >
          Node gateway
        </Label>
        <Input
          id="settings-node-gateway"
          readOnly
          value="http://127.0.0.1:7509"
          onFocus={(event) => event.currentTarget.select()}
          className="font-mono text-xs"
        />
      </div>

      <p className="text-xs text-text-muted">
        Better River talks to the local node gateway at this address. All room
        state lives on Freenet — there are no central servers.
      </p>
    </SectionCard>
  )
}
