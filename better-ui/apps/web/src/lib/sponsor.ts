// Port of the Dioxus client's newcomer sponsor control (newcomer_sponsor.rs +
// members/newcomer_prompt.rs), driven by the shared sponsor_offer snapshot.
import type { SponsorOffer } from '@better-river/client'

export type SponsorMode = 'inert' | 'sponsor' | 'nearly_full'
export type SponsorPhase = 'sending' | 'retry'

export interface SponsorPending {
  name: string
  phase: SponsorPhase
}

export type SponsoringsByRoom = Record<string, Record<string, SponsorPending>>

export interface SponsorNearlyFull {
  held: number
  max: number
}

export interface SponsorContext {
  nearlyFull: SponsorNearlyFull | null
  sponsorable: Set<string>
}

export const NEWCOMER_TOOLTIP =
  "New member: joined without an invitation, so they're limited until a member sponsors them."
export const SPONSOR_TOOLTIP = `${NEWCOMER_TOOLTIP} Click this tag to sponsor them.`
export const WAITING_SPONSOR_TOOLTIP = `${NEWCOMER_TOOLTIP} Click to sponsor them.`
export const WAITING_HELP =
  'Click Sponsor to make a newcomer a full member. They keep their name and messages.'
export const JUMP_TO_MESSAGE = 'Jump to message'
export const NO_VISIBLE_MESSAGES = 'No visible messages'
export const SPONSOR_CAP_MS = 20_000

export function nearlyFullText(held: number, max: number): string {
  return `The room is nearly full (${held} of ${max} members), so new members can't be sponsored.`
}

export function nearlyFullTooltip(held: number, max: number): string {
  return `New. ${nearlyFullText(held, max)}`
}

export function sponsorContext(offer?: SponsorOffer | null): SponsorContext {
  if (!offer || offer.kind === 'not_a_sponsor') {
    return { nearlyFull: null, sponsorable: new Set() }
  }
  if (offer.kind === 'nearly_full') {
    return {
      nearlyFull: { held: offer.held, max: offer.max },
      sponsorable: new Set(),
    }
  }
  return { nearlyFull: null, sponsorable: new Set(offer.newcomers) }
}

export function sponsorModeFor(
  ctx: SponsorContext,
  memberId: string,
): SponsorMode {
  if (ctx.sponsorable.has(memberId)) return 'sponsor'
  if (ctx.nearlyFull) return 'nearly_full'
  return 'inert'
}

export function newcomerMarkerTooltip(
  mode: SponsorMode,
  nearlyFullTooltipText: string | null,
): string {
  if (mode === 'sponsor') return SPONSOR_TOOLTIP
  if (mode === 'nearly_full') return nearlyFullTooltipText ?? NEWCOMER_TOOLTIP
  return NEWCOMER_TOOLTIP
}

export function newcomerMarkerAriaLabel(
  mode: SponsorMode,
  name: string,
  pending: boolean,
  nearlyFullTooltipText: string | null,
): string {
  if (pending) return `Sponsoring ${name}`
  if (mode === 'sponsor') return `Sponsor ${name} as a full member`
  return newcomerMarkerTooltip(mode, nearlyFullTooltipText)
}
