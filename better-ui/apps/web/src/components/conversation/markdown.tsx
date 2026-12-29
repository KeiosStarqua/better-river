import { Fragment, useMemo, type ReactNode } from 'react'
import { cn } from '@better-river/ui/lib/utils'
import {
  labelClaimsContradict,
  localPathForShareTarget,
  parseShareLink,
} from '#/lib/share-link'

export interface MentionTarget {
  id: string
  displayName: string
  nickname?: string
  shortHandle?: string
}

export interface MarkdownProps {
  text: string
  members?: MentionTarget[]
  onMentionClick?: (memberId: string) => void
  className?: string
}

interface InlineContext {
  memberByLower: Map<string, MentionTarget>
  memberRegex: RegExp | null
  genericMentionRegex: RegExp
  onMentionClick?: (memberId: string) => void
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function sanitizeUrl(raw: string): string | null {
  const value = raw.trim()
  if (!/^(https?:\/\/|mailto:)/i.test(value)) return null
  try {
    const parsed = new URL(value)
    if (
      parsed.protocol === 'http:' ||
      parsed.protocol === 'https:' ||
      parsed.protocol === 'mailto:'
    ) {
      return value
    }
  } catch {
    return null
  }
  return null
}

function countChar(value: string, char: string): number {
  let count = 0
  for (const c of value) if (c === char) count += 1
  return count
}

function trimUrl(raw: string): { url: string; trailing: string } {
  let url = raw
  let trailing = ''
  while (/[.,;:!?)\]'"”’]$/.test(url)) {
    const ch = url[url.length - 1]
    if (ch === ')' && countChar(url, '(') >= countChar(url, ')')) break
    trailing = ch + trailing
    url = url.slice(0, -1)
  }
  return { url, trailing }
}

function renderPlainText(text: string, keyPrefix: string, ctx: InlineContext): ReactNode[] {
  if (!text) return []
  const regex = ctx.memberRegex ?? ctx.genericMentionRegex
  const re = new RegExp(regex.source, regex.flags)
  const out: ReactNode[] = []
  let last = 0
  let match: RegExpExecArray | null
  while ((match = re.exec(text)) !== null) {
    if (match[0].length === 0) {
      re.lastIndex += 1
      continue
    }
    if (match.index > last) out.push(text.slice(last, match.index))
    const label = match[0]
    const name = match[1] ?? label.slice(1)
    const member = ctx.memberByLower.get(name.toLowerCase())
    const key = `${keyPrefix}-m${match.index}`
    if (member && ctx.onMentionClick) {
      const onClick = ctx.onMentionClick
      out.push(
        <button
          key={key}
          type="button"
          onClick={() => onClick(member.id)}
          title={`View ${member.displayName}`}
          className="mx-px inline rounded bg-accent-soft px-1 py-0 font-medium text-link transition-colors hover:text-link-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          {label}
        </button>,
      )
    } else {
      out.push(
        <span key={key} className="rounded bg-accent-soft px-1 py-0 font-medium text-link">
          {label}
        </span>,
      )
    }
    last = match.index + match[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

const INLINE_RE =
  /`([^`\n]+)`|\*\*([^*\n]+)\*\*|\[([^\]\n]+)\]\(([^)\s<>"']+)\)|(https?:\/\/[^\s<>"']+)|(freenet:[^\s<>"']+)|\*([^*\n]+)\*/g

function renderInline(
  text: string,
  ctx: InlineContext,
  keyPrefix: string,
  depth = 0,
): ReactNode[] {
  if (!text) return []
  if (depth > 4) return [text]
  const re = new RegExp(INLINE_RE.source, 'g')
  const out: ReactNode[] = []
  let last = 0
  let match: RegExpExecArray | null
  while ((match = re.exec(text)) !== null) {
    if (match[0].length === 0) {
      re.lastIndex += 1
      continue
    }
    if (match.index > last) {
      out.push(...renderPlainText(text.slice(last, match.index), `${keyPrefix}-t${last}`, ctx))
    }
    const key = `${keyPrefix}-i${match.index}`
    if (match[1] !== undefined) {
      out.push(
        <code key={key} className="rounded bg-black/10 px-1 py-0.5 font-mono text-[0.85em] dark:bg-white/15">
          {match[1]}
        </code>,
      )
    } else if (match[2] !== undefined) {
      out.push(
        <strong key={key} className="font-semibold text-text">
          {renderInline(match[2], ctx, key, depth + 1)}
        </strong>,
      )
    } else if (match[3] !== undefined && match[4] !== undefined) {
      const label = match[3]
      const rawHref = match[4]
      const shareTarget = parseShareLink(rawHref)
      const href = shareTarget ? localPathForShareTarget(shareTarget) : sanitizeUrl(rawHref)
      if (href && !labelClaimsContradict([label], rawHref)) {
        out.push(
          <a
            key={key}
            href={href}
            target={shareTarget ? undefined : '_blank'}
            rel={shareTarget ? undefined : 'noopener noreferrer'}
            data-share-link={shareTarget ? 'true' : undefined}
          >
            {renderInline(label, ctx, key, depth + 1)}
          </a>,
        )
      } else {
        out.push(<span key={key}>{renderInline(label, ctx, key, depth + 1)}</span>)
      }
    } else if (match[5] !== undefined) {
      const { url, trailing } = trimUrl(match[5])
      const shareTarget = parseShareLink(url)
      const href = shareTarget ? localPathForShareTarget(shareTarget) : sanitizeUrl(url)
      if (href && !labelClaimsContradict([url], url)) {
        out.push(
          <a
            key={key}
            href={href}
            target={shareTarget ? undefined : '_blank'}
            rel={shareTarget ? undefined : 'noopener noreferrer'}
            data-share-link={shareTarget ? 'true' : undefined}
          >
            {url}
          </a>,
        )
      } else {
        out.push(<span key={key}>{url}</span>)
      }
      if (trailing) out.push(trailing)
    } else if (match[6] !== undefined) {
      const { url, trailing } = trimUrl(match[6])
      const shareTarget = parseShareLink(url)
      if (shareTarget) {
        out.push(
          <a key={key} href={localPathForShareTarget(shareTarget)} data-share-link="true">
            {url}
          </a>,
        )
      } else {
        out.push(<span key={key}>{url}</span>)
      }
      if (trailing) out.push(trailing)
    } else if (match[7] !== undefined) {
      out.push(
        <em key={key} className="italic">
          {renderInline(match[7], ctx, key, depth + 1)}
        </em>,
      )
    }
    last = match.index + match[0].length
  }
  if (last < text.length) {
    out.push(...renderPlainText(text.slice(last), `${keyPrefix}-t${last}`, ctx))
  }
  return out
}

const HEADING_RE = /^(#{1,3})\s+(.+)$/
const UL_RE = /^\s*[-*]\s+(.*)$/
const OL_RE = /^\s*\d+\.\s+(.*)$/

function isBlockStart(line: string): boolean {
  const trimmed = line.trim()
  return (
    trimmed.startsWith('```') ||
    HEADING_RE.test(trimmed) ||
    trimmed.startsWith('>') ||
    UL_RE.test(line) ||
    OL_RE.test(line)
  )
}

function parseBlocks(text: string, ctx: InlineContext): ReactNode[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const nodes: ReactNode[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i] ?? ''
    const trimmed = line.trim()
    if (!trimmed) {
      i += 1
      continue
    }

    if (trimmed.startsWith('```')) {
      const start = i
      const lang = trimmed.slice(3).trim()
      i += 1
      const code: string[] = []
      while (i < lines.length && !(lines[i] ?? '').trim().startsWith('```')) {
        code.push(lines[i] ?? '')
        i += 1
      }
      if (i < lines.length) i += 1
      nodes.push(
        <pre key={`b-${start}`} data-language={lang || undefined} className="my-1.5">
          <code className="font-mono text-xs leading-relaxed">{code.join('\n')}</code>
        </pre>,
      )
      continue
    }

    const heading = HEADING_RE.exec(trimmed)
    if (heading) {
      const level = heading[1]?.length ?? 1
      const content = renderInline(heading[2] ?? '', ctx, `h-${i}`)
      if (level === 1) {
        nodes.push(
          <h1 key={`b-${i}`} className="mt-2 mb-1 text-base font-bold text-text first:mt-0">
            {content}
          </h1>,
        )
      } else if (level === 2) {
        nodes.push(
          <h2 key={`b-${i}`} className="mt-2 mb-1 text-sm font-bold text-text first:mt-0">
            {content}
          </h2>,
        )
      } else {
        nodes.push(
          <h3 key={`b-${i}`} className="mt-1.5 mb-0.5 text-sm font-semibold text-text first:mt-0">
            {content}
          </h3>,
        )
      }
      i += 1
      continue
    }

    if (trimmed.startsWith('>')) {
      const start = i
      const quoteLines: string[] = []
      while (i < lines.length && (lines[i] ?? '').trim().startsWith('>')) {
        quoteLines.push((lines[i] ?? '').trim().replace(/^>\s?/, ''))
        i += 1
      }
      nodes.push(
        <blockquote key={`b-${start}`} className="my-2 text-sm">
          {quoteLines.map((quoteLine, idx) => (
            <Fragment key={idx}>
              {idx > 0 && <br />}
              {renderInline(quoteLine, ctx, `q-${start}-${idx}`)}
            </Fragment>
          ))}
        </blockquote>,
      )
      continue
    }

    if (UL_RE.test(line)) {
      const start = i
      const items: string[] = []
      while (i < lines.length) {
        const match = UL_RE.exec(lines[i] ?? '')
        if (!match) break
        items.push(match[1] ?? '')
        i += 1
      }
      nodes.push(
        <ul key={`b-${start}`} className="my-1.5">
          {items.map((item, idx) => (
            <li key={idx} className="my-0.5">
              {renderInline(item, ctx, `li-${start}-${idx}`)}
            </li>
          ))}
        </ul>,
      )
      continue
    }

    if (OL_RE.test(line)) {
      const start = i
      const items: string[] = []
      while (i < lines.length) {
        const match = OL_RE.exec(lines[i] ?? '')
        if (!match) break
        items.push(match[1] ?? '')
        i += 1
      }
      nodes.push(
        <ol key={`b-${start}`} className="my-1.5">
          {items.map((item, idx) => (
            <li key={idx} className="my-0.5">
              {renderInline(item, ctx, `oli-${start}-${idx}`)}
            </li>
          ))}
        </ol>,
      )
      continue
    }

    const start = i
    const para: string[] = []
    while (i < lines.length) {
      const current = lines[i] ?? ''
      const currentTrimmed = current.trim()
      if (!currentTrimmed) break
      if (i !== start && isBlockStart(current)) break
      para.push(currentTrimmed)
      i += 1
    }
    nodes.push(
      <p key={`b-${start}`} className="my-0">
        {para.map((paragraphLine, idx) => (
          <Fragment key={idx}>
            {idx > 0 && <br />}
            {renderInline(paragraphLine, ctx, `p-${start}-${idx}`)}
          </Fragment>
        ))}
      </p>,
    )
  }
  return nodes
}

export function Markdown({ text, members, onMentionClick, className }: MarkdownProps) {
  const ctx = useMemo<InlineContext>(() => {
    const memberByLower = new Map<string, MentionTarget>()
    const names = new Set<string>()
    for (const member of members ?? []) {
      for (const candidate of [member.displayName, member.nickname, member.shortHandle]) {
        if (!candidate) continue
        const key = candidate.toLowerCase()
        if (!memberByLower.has(key)) memberByLower.set(key, member)
        names.add(candidate)
      }
    }
    const nameList = [...names]
      .filter(Boolean)
      .sort((a, b) => b.length - a.length)
      .map(escapeRegExp)
    const memberRegex =
      nameList.length > 0
        ? new RegExp(`(?<![\\w.])@(${nameList.join('|')})(?![\\w-])`, 'gi')
        : null
    return {
      memberByLower,
      memberRegex,
      genericMentionRegex: /(?<![\w.])@[A-Za-z][\w-]*/g,
      onMentionClick,
    }
  }, [members, onMentionClick])

  return (
    <div
      className={cn(
        'river-prose max-w-none text-sm leading-relaxed text-text-message break-words',
        className,
      )}
    >
      {parseBlocks(text, ctx)}
    </div>
  )
}
