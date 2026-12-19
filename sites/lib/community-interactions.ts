export const reactionLabels = {
  idea: 'Inspiriert mich',
  thanks: 'Danke',
  applause: 'Applaus',
} as const

export type Reaction = keyof typeof reactionLabels
export const reactionKeys = Object.keys(reactionLabels) as Reaction[]

export interface PostInteractions {
  reactions: Record<Reaction, number>
  mine: Reaction | null
  poll: { options: string[]; counts: number[]; choice: number | null } | null
}

export interface ProjectScore {
  average: number | null
  count: number
  mine: number | null
}

export function validPoll(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length < 2 || value.length > 5) return null
  const options = value.map(v => typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '')
  if (options.some(v => !v || v.length > 80)) return null
  return new Set(options.map(v => v.toLocaleLowerCase('de-DE'))).size === options.length ? options : null
}
