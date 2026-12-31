import { NAME_TAG_SEPARATOR, tagTooltip } from '#/lib/name-collision'

export function MemberIdTag({
  testId,
  name,
  tag,
  className = '',
}: {
  testId: string
  name: string
  tag: string
  className?: string
}) {
  return (
    <span
      data-testid={testId}
      className={`member-id-tag font-mono text-[0.85em] font-normal leading-none whitespace-nowrap text-text-muted ${className}`}
      title={tagTooltip(name)}
    >
      {NAME_TAG_SEPARATOR}
      {tag}
    </span>
  )
}
