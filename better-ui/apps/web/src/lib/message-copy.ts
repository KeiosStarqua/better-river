export interface CopyQuote {
  author: string | null
  text: string
}

export interface CopyItem {
  group: string
  author: string
  time: string
  quote: CopyQuote | null
  text: string
}

export function formatMessagesForCopy(items: CopyItem[]): string {
  let out = ''
  let previous: string | null = null
  for (const item of items) {
    if (previous !== null) out += '\n\n'
    if (previous !== item.group) out += `${item.author} (${item.time}):\n`
    previous = item.group
    if (item.quote) {
      const lines = item.quote.text.split(/\r?\n/)
      lines.forEach((line, index) => {
        const prefix =
          item.quote?.author && index === 0
            ? `> ${item.quote.author}: `
            : '> '
        out += line.length === 0 ? prefix.trimEnd() : prefix
        out += line
        out += '\n'
      })
    }
    out += item.text.replace(/[\r\n]+$/, '')
  }
  return out
}
