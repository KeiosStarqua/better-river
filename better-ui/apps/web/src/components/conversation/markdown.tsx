import { Fragment, useMemo, type ReactNode } from 'react'
import { cn } from '@better-river/ui/lib/utils'
import {
  betterRiverRoomRoute,
  isBehindFreenetGateway,
  parseFreenetLink,
  resolveAnchor,
  trimBareFreenetToken,
} from '#/lib/freenet-links'
import { parseRoomImageSource } from '#/lib/room-media-token'
import { RoomImage } from './room-image'

function linkProps(href: string) {
  return href.startsWith('#')
    ? { 'data-freenet-no-intercept': 'true' }
    : { target: '_blank', rel: 'noopener noreferrer' }
}

export interface MentionTarget {
  id: string
  displayName: string
  nickname?: string
  shortHandle?: string
  nameTag?: string | null
}

export interface MarkdownProps {
  text: string
  members?: MentionTarget[]
  onMentionClick?: (memberId: string) => void
  mediaContext?: { roomId: string; authorId: string }
  className?: string
}

interface InlineContext {
  memberByLower: Map<string, MentionTarget>
  memberRegex: RegExp | null
  genericMentionRegex: RegExp
  onMentionClick?: (memberId: string) => void
  mediaContext?: { roomId: string; authorId: string }
  behindGateway: boolean
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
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
          {member.nameTag ? (
            <span
              data-testid="mention-chip-id-tag"
              className="font-mono text-[0.85em] font-normal text-text-muted"
            >
              {' · '}
              {member.nameTag}
            </span>
          ) : null}
        </button>,
      )
    } else {
      out.push(
        <span key={key} className="rounded bg-accent-soft px-1 py-0 font-medium text-link">
          {label}
          {member?.nameTag ? (
            <span
              data-testid="mention-chip-id-tag"
              className="font-mono text-[0.85em] font-normal text-text-muted"
            >
              {' · '}
              {member.nameTag}
            </span>
          ) : null}
        </span>,
      )
    }
    last = match.index + match[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

const INLINE_RE = new RegExp(
  [
    '`([^`\\n]+)`', // 1 inline code
    '\\*\\*([^*\\n]+)\\*\\*', // 2 strong
    '!\\[([^\\]\\n]*)\\]\\(([^)\\n]*)\\)', // 3 image alt, 4 image src
    // 5 link label, 6 href, 7-9 title ("…", '…', (…))
    '\\[([^\\]\\n]+)\\]\\(\\s*((?:[^()\\s<>"\']|\\([^()\\s]*\\))+)(?:\\s+(?:"([^"\\n]*)"|\'([^\'\\n]*)\'|\\(([^()\\n]*)\\)))?\\s*\\)',
    '<((?:https?:\\/\\/|mailto:|freenet:(?:\\/\\/)?)[^>\\s]+)>', // 10 angle autolink
    '(?<![A-Za-z0-9])(freenet:(?:\\/\\/)?[^\\s<>"\']+)', // 11 bare freenet link
    '(https?:\\/\\/[^\\s<>"\']+)', // 12 bare http(s) link
    '\\*([^*\\n]+)\\*', // 13 italic
  ].join('|'),
  'g',
)

function renderInline(
  text: string,
  ctx: InlineContext,
  keyPrefix: string,
  depth = 0,
  inLink = false,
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
      out.push(
        ...renderPlainText(
          text.slice(last, match.index),
          `${keyPrefix}-t${last}`,
          ctx,
        ),
      )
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
          {renderInline(match[2], ctx, key, depth + 1, inLink)}
        </strong>,
      )
    } else if (match[3] !== undefined && match[4] !== undefined) {
      const alt = match[3]
      const src = match[4].trim().split(/\s+/)[0] ?? ''
      const roomImage = ctx.mediaContext ? parseRoomImageSource(src) : null
      if (roomImage && ctx.mediaContext) {
        out.push(
          <RoomImage
            key={key}
            token={roomImage.token}
            reference={roomImage.reference}
            alt={alt}
            roomId={ctx.mediaContext.roomId}
            authorId={ctx.mediaContext.authorId}
          />,
        )
      } else {
        // Images are shown as their alt text and address, never rendered.
        const label = alt && src ? `${alt} (${src})` : alt || src
        if (label) out.push(label)
      }
    } else if (match[5] !== undefined && match[6] !== undefined) {
      const labelRaw = match[5]
      const title = match[7] ?? match[8] ?? match[9]
      const renderLabel = (override?: string) =>
        renderInline(override ?? labelRaw, ctx, key, depth + 1, true)
      if (inLink) {
        out.push(<span key={key}>{renderLabel()}</span>)
      } else {
        // A nested angle autolink in a label is flattened to its text, so
        // `[<freenet:A>](https://evil/)` still opens A.
        const nestedAngle = /^<([^<>\s]+)>$/.exec(labelRaw)
        const labelText = nestedAngle ? nestedAngle[1]! : labelRaw
        const hasLabelMarkup = nestedAngle
          ? false
          : /[`*<>[\]]/.test(labelRaw)
        const resolved = resolveAnchor({
          href: match[6],
          labelText,
          hasLabelMarkup,
          title,
          behindGateway: ctx.behindGateway,
        })
        if (resolved) {
          out.push(
            <a
              key={key}
              href={resolved.href}
              title={resolved.title || undefined}
              {...linkProps(resolved.href)}
            >
              {renderLabel(resolved.label)}
            </a>,
          )
        } else {
          out.push(<span key={key}>{renderLabel()}</span>)
        }
      }
    } else if (match[10] !== undefined) {
      const target = match[10]
      if (/^freenet:/i.test(target)) {
        const share = !inLink && ctx.behindGateway ? parseFreenetLink(target) : null
        if (share) {
          const href = betterRiverRoomRoute(target) ?? share.localPath
          out.push(
            <a key={key} href={href} {...linkProps(href)}>
              {target}
            </a>,
          )
        } else {
          out.push(target)
        }
      } else if (inLink) {
        out.push(target)
      } else {
        const resolved = resolveAnchor({
          href: target,
          labelText: target,
          hasLabelMarkup: false,
          behindGateway: ctx.behindGateway,
        })
        if (resolved) {
          out.push(
            <a key={key} href={resolved.href} {...linkProps(resolved.href)}>
              {resolved.label ?? target}
            </a>,
          )
        } else {
          out.push(target)
        }
      }
    } else if (match[11] !== undefined) {
      const raw = match[11]
      if (inLink || !ctx.behindGateway) {
        out.push(raw)
      } else {
        const token = trimBareFreenetToken(raw)
        const share = parseFreenetLink(token)
        if (share) {
          const href = betterRiverRoomRoute(token) ?? share.localPath
          out.push(
            <a key={key} href={href} {...linkProps(href)}>
              {token}
            </a>,
          )
          const trailing = raw.slice(token.length)
          if (trailing) out.push(trailing)
        } else {
          out.push(raw)
        }
      }
    } else if (match[12] !== undefined) {
      const { url, trailing } = trimUrl(match[12])
      if (inLink) {
        out.push(url)
      } else {
        const resolved = resolveAnchor({
          href: url,
          labelText: url,
          hasLabelMarkup: false,
          behindGateway: ctx.behindGateway,
        })
        if (resolved) {
          out.push(
            <a key={key} href={resolved.href} {...linkProps(resolved.href)}>
              {resolved.label ?? url}
            </a>,
          )
        } else {
          out.push(url)
        }
      }
      if (trailing) out.push(trailing)
    } else if (match[13] !== undefined) {
      out.push(
        <em key={key} className="italic">
          {renderInline(match[13], ctx, key, depth + 1, inLink)}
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

export function Markdown({ text, members, onMentionClick, mediaContext, className }: MarkdownProps) {
  const behindGateway =
    typeof window !== 'undefined' &&
    isBehindFreenetGateway(window.location.pathname)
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
      mediaContext,
      behindGateway,
    }
  }, [members, onMentionClick, mediaContext, behindGateway])

  return (
    <div
      className={cn(
        'river-prose max-w-none text-sm leading-[22px] text-text-message break-words',
        className,
      )}
    >
      {parseBlocks(text, ctx)}
    </div>
  )
}
