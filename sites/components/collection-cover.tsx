// Use a consistent fallback from the site's commissioned artwork. Never
// substitute a generated title or description for the author's own text.
const themes = [
  ['courses','mint'], ['pathways','blue'], ['knowledge','sun'], ['missions','coral'],
  ['members','mint'], ['resources','blue'], ['projects','coral'], ['skills','sun'],
  ['community','blue'], ['drafts','mint'], ['chat','coral'], ['events','sun'],
] as const

export function CollectionCover({ id, title, src, project = false }: {
  id: string; title: string; src?: string | null; project?: boolean
}) {
  if (src) return <img loading="lazy" decoding="async" className="fc-collection-photo" src={src} alt="" />
  const seed = id.split('').reduce((h,ch) => Math.imul(h,31)+ch.charCodeAt(0) >>> 0, project ? 7 : 1)
  const topic = /\b(web|code|data|programm|technik)/i.test(title) ? 1 :
    /design|kreativ|illustr|kunst|zeichnen/i.test(title) ? 6 :
    /sprache|sprech|kommunik/i.test(title) ? 10 :
    /team|community|führung/i.test(title) ? 4 : seed % themes.length
  const [asset] = themes[topic]
  const shade = themes[(seed+topic)%themes.length][1]
  return <span aria-hidden className="fc-collection-cover" data-shade={shade}>
    <img alt="" loading="lazy" decoding="async" src={`/images/navigation/${asset}.webp`} />
  </span>
}
