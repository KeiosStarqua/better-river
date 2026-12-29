import { useEffect, useState } from 'react'
import QRCode from 'qrcode'

export function InviteQr({ code }: { code: string }) {
  const [svg, setSvg] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setSvg(null)
    setError(null)
    if (!code) return
    QRCode.toString(code, {
      type: 'svg',
      errorCorrectionLevel: 'M',
      margin: 4,
    })
      .then((markup) => {
        if (!cancelled) setSvg(markup)
      })
      .catch(() => {
        if (!cancelled) setError('This invitation is too long to show as a QR code.')
      })
    return () => {
      cancelled = true
    }
  }, [code])

  if (error) {
    return (
      <p data-testid="invite-qr-error" className="text-sm text-danger-text">
        {error}
      </p>
    )
  }
  if (!svg) {
    return <p className="text-xs text-text-muted">Generating QR code…</p>
  }
  return (
    <div
      data-testid="invite-qr"
      className="w-full max-w-56 rounded-lg bg-white p-3 [&_svg]:block [&_svg]:h-auto [&_svg]:w-full"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  )
}
