/** Extracts the message id from a copied message link's route hash (`#<id>`). */
export function messageIdFromHash(hash: string): string | null {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash
  if (!raw || raw.includes('/') || raw.includes('?')) return null
  return raw
}
