import { useCallback, useEffect, useRef, useState } from 'react'
import { QrCodeIcon, XIcon } from '@phosphor-icons/react'
import jsQR from 'jsqr'
import { Button } from '@better-river/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@better-river/ui/components/dialog'
import { invitationTextFromScan } from './invite-code'

interface BarcodeDetectorLike {
  detect(source: ImageBitmapSource | HTMLVideoElement): Promise<Array<{ rawValue: string }>>
}

type DetectorCtor = new (options: { formats: string[] }) => BarcodeDetectorLike

function detectorCtor(): DetectorCtor | null {
  if (typeof window === 'undefined') return null
  const ctor = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector
  return typeof ctor === 'function' ? ctor : null
}

export function qrScanSupported(): boolean {
  return typeof window !== 'undefined' && typeof document !== 'undefined'
}

function isOpaqueOrigin(): boolean {
  if (typeof window === 'undefined') return true
  return window.origin === 'null'
}

function errorMessage(err: unknown): string {
  const name = err && typeof err === 'object' && 'name' in err ? String(err.name) : ''
  const message = err instanceof Error ? err.message : String(err)
  if (name === 'NotAllowedError') {
    return 'Camera permission was denied. Paste the code, or allow the camera and try again.'
  }
  if (name === 'NotFoundError') return 'No camera was found on this device.'
  if (name === 'NotReadableError') return 'The camera is in use by another app.'
  if (name === 'SecurityError') return 'The camera is blocked for this page.'
  return message || 'Could not scan a QR code.'
}

async function detectRawFromSource(
  source: ImageBitmapSource | HTMLVideoElement,
): Promise<string | null> {
  const Ctor = detectorCtor()
  if (Ctor) {
    try {
      const detector = new Ctor({ formats: ['qr_code'] })
      const results = await detector.detect(source)
      for (const result of results) {
        if (result.rawValue?.trim()) return result.rawValue
      }
      if (results.length > 0) return null
    } catch {
      // Fall through to the WASM decoder.
    }
  }
  const width =
    source instanceof HTMLVideoElement
      ? source.videoWidth
      : 'width' in source
        ? Number(source.width)
        : 0
  const height =
    source instanceof HTMLVideoElement
      ? source.videoHeight
      : 'height' in source
        ? Number(source.height)
        : 0
  if (!width || !height) return null
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  ctx.drawImage(source as CanvasImageSource, 0, 0, width, height)
  const image = ctx.getImageData(0, 0, width, height)
  const decoded = jsQR(image.data, width, height)
  return decoded?.data?.trim() ? decoded.data : null
}

export function QrScanDialog({
  open,
  onOpenChange,
  onCode,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCode: (code: string) => void
}) {
  const [error, setError] = useState<string | null>(null)
  const [scanning, setScanning] = useState(false)
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
  }, [])

  const accept = useCallback(
    (raw: string) => {
      const code = invitationTextFromScan(raw)
      if (!code) return
      stopCamera()
      onCode(code)
      onOpenChange(false)
    },
    [onCode, onOpenChange, stopCamera],
  )
  const acceptRef = useRef(accept)
  acceptRef.current = accept

  useEffect(() => {
    if (!open) {
      stopCamera()
      setError(null)
      setScanning(false)
      return
    }
    if (isOpaqueOrigin()) {
      // The deployed gateway iframe has an opaque origin, so getUserMedia is
      // blocked; the still-photo input below handles scanning there.
      return
    }
    let cancelled = false
    let timer: number | null = null
    setError(null)
    setScanning(true)
    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: { ideal: 'environment' } } })
      .then(async (stream) => {
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop())
          return
        }
        streamRef.current = stream
        const video = videoRef.current
        if (video) {
          video.srcObject = stream
          video.muted = true
          await video.play().catch(() => {})
        }
        timer = window.setInterval(() => {
          const current = videoRef.current
          if (!current || current.readyState < 2) return
          void detectRawFromSource(current)
            .then((raw) => {
              if (raw && !cancelled) acceptRef.current(raw)
            })
            .catch(() => {})
        }, 250)
      })
      .catch((err) => {
        if (!cancelled) {
          setScanning(false)
          setError(errorMessage(err))
        }
      })
    return () => {
      cancelled = true
      if (timer !== null) window.clearInterval(timer)
      stopCamera()
    }
  }, [open, stopCamera])

  const handleFile = async (file: File) => {
    setError(null)
    try {
      const bitmap = await createImageBitmap(file)
      const raw = await detectRawFromSource(bitmap)
      bitmap.close()
      if (raw) accept(raw)
      else setError('No QR code was found in that photo. Try again, or paste the code.')
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" data-testid="qr-scan-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <QrCodeIcon className="size-4" aria-hidden="true" />
            Scan invite QR code
          </DialogTitle>
          <DialogDescription>
            {isOpaqueOrigin()
              ? 'Take or choose a photo of the QR code.'
              : 'Point the camera at the invitation QR code.'}
          </DialogDescription>
        </DialogHeader>
        {!isOpaqueOrigin() ? (
          <div className="overflow-hidden rounded-lg border border-border bg-black">
            <video
              ref={videoRef}
              data-testid="qr-scan-video"
              className="aspect-square w-full object-cover"
              playsInline
            />
          </div>
        ) : null}
        <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-border px-3 py-3 text-sm text-text-secondary hover:bg-surface-hover">
          <QrCodeIcon className="size-4" aria-hidden="true" />
          <span>Take or choose a photo of the QR code</span>
          <input
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            data-testid="qr-scan-file-input"
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) void handleFile(file)
            }}
          />
        </label>
        {error ? (
          <p role="alert" className="text-xs text-danger-text">
            {error}
          </p>
        ) : null}
        {scanning ? (
          <p className="text-xs text-text-muted">Scanning…</p>
        ) : null}
        <div className="flex justify-end">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            <XIcon className="size-4" aria-hidden="true" />
            Close
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
