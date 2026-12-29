import { formatMessagesForCopy, type CopyItem } from './message-copy'

const START_TO_START = 0
const END_TO_END = 2

function transcriptForSelection(): string | null {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null
  const selection = window.getSelection()
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null
  const range = selection.getRangeAt(0)
  const history = document.querySelector('[data-conversation-history="true"]')
  if (!history || !history.contains(range.commonAncestorContainer)) return null
  const rows = history.querySelectorAll<HTMLElement>('[data-message-row="true"]')
  const items: CopyItem[] = []
  for (const row of rows) {
    const body = row.querySelector<HTMLElement>('[data-copy-body="true"]')
    if (!body) continue
    const bodyRange = document.createRange()
    bodyRange.selectNodeContents(body)
    const inside = range.cloneRange()
    const beforeStart =
      range.compareBoundaryPoints(START_TO_START, bodyRange) < 0
    const afterEnd = range.compareBoundaryPoints(END_TO_END, bodyRange) > 0
    if (beforeStart) inside.setStart(body, 0)
    if (afterEnd) inside.setEnd(body, body.childNodes.length)
    if (inside.collapsed || inside.toString().trim().length === 0) continue
    const author = row.dataset.copyAuthor
    const group = row.dataset.copyGroup
    if (!author || !group) return null
    const quoteText = row.dataset.copyQuoteText
    items.push({
      group,
      author,
      time: row.dataset.copyTime ?? '',
      quote:
        quoteText !== undefined
          ? { author: row.dataset.copyQuoteAuthor ?? null, text: quoteText }
          : null,
      text: row.dataset.copyText ?? '',
    })
  }
  if (items.length < 2) return null
  return formatMessagesForCopy(items)
}

export function installCopySelectionHandler(): () => void {
  if (typeof document === 'undefined') return () => {}
  const onCopy = (event: ClipboardEvent) => {
    const text = transcriptForSelection()
    if (!text || !event.clipboardData) return
    event.clipboardData.setData('text/plain', text)
    event.preventDefault()
  }
  document.addEventListener('copy', onCopy)
  return () => document.removeEventListener('copy', onCopy)
}
