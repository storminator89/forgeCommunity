import { getSafeNavigationUrl } from '@/lib/security'

export const resultNames = {
  course: 'Kurs', event: 'Event', member: 'Mitglied', post: 'Beitrag',
  resource: 'Ressource', article: 'Artikel', project: 'Projekt', skill: 'Skill'
} as const

export interface SearchTarget {
  id: string
  title: string
  type: keyof typeof resultNames
  url?: string
}

export const getResultHref = (result: SearchTarget) => {
    switch (result.type) {
      case 'course':
        return `/courses/${encodeURIComponent(result.id)}`;
      case 'event':
        return `/events#event-${encodeURIComponent(result.id)}`;
      case 'member':
        return `/profile/${encodeURIComponent(result.id)}`;
      case 'post':
        return `/community#post-${encodeURIComponent(result.id)}`;
      case 'resource':
        return getSafeNavigationUrl(result.url) ?? '/resources';
      case 'article':
        return `/knowledgebase/${encodeURIComponent(result.id)}`;
      case 'project':
        return `/projects/${encodeURIComponent(result.id)}`;
      case 'skill':
        return `/skills?query=${encodeURIComponent(result.title)}`;
    }
  };
