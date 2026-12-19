export const homeChoices = {
  learn: 'Kurse entdecken',
  connect: 'Menschen kennenlernen',
  build: 'Projekte zeigen',
  explore: 'Alles erkunden',
}
export type HomeFocus = keyof typeof homeChoices
export interface HomeData {
  focus: HomeFocus
  introDone: boolean
  week: { post: boolean; reply: boolean; project: boolean }
  skills: string[]
  events: { id: string; title: string; date: string; attending: boolean; timezone: string }[]
  conversations: { id: string; title: string; author: string | null; image: string | null; comments: number }[]
  project: { id: string; title: string; imageUrl: string | null; author: string | null } | null
}
