import { Home, Users, GraduationCap, Calendar, Library, BookOpen, Briefcase, Award, Bookmark, Route,
  MessageCircle, Bell, Settings, Info, LayoutDashboard, Search, Flag } from 'lucide-react';

export const navigationGroups = [
  { title: 'Entdecken', items: [
    { name: 'Übersicht', icon: Home, href: '/dashboard' },
    { name: 'Community', icon: Users, href: '/community' },
    { name: 'Mitglieder', icon: Users, href: '/members' },
    { name: 'Projekte', icon: Briefcase, href: '/showcases', aliases: ['/projects'] },
    { name: 'Events', icon: Calendar, href: '/events' },
  ] },
  { title: 'Wissen & Lernen', items: [
    { name: 'Kurse', icon: GraduationCap, href: '/courses' },
    { name: 'Lernpfade', icon: Route, href: '/courses/pathways' },
    { name: 'Wissensdatenbank', icon: Library, href: '/knowledgebase' },
    { name: 'Ressourcen', icon: BookOpen, href: '/resources' },
    { name: 'Skills', icon: Award, href: '/skills' },
  ] },
  { title: 'Dein Bereich', items: [
    { name: 'Mein Lernweg', icon: BookOpen, href: '/courses/journey' },
    { name: 'Space-Missionen', icon: Flag, href: '/community/missions' },
    { name: 'Meine Entwürfe', icon: Bookmark, href: '/knowledgebase/drafts' },
    { name: 'Chat', icon: MessageCircle, href: '/chat' },
    { name: 'Benachrichtigungen', icon: Bell, href: '/notifications' },
    { name: 'Suche', icon: Search, href: '/search' },
  ] },
];
export const utilityNavigation = [
  { name: 'Einstellungen', icon: Settings, href: '/settings' },
  { name: 'Über uns', icon: Info, href: '/about' },
];
export const adminNavigation = [
  { name: 'Statistik', icon: LayoutDashboard, href: '/admin/dashboard' },
  { name: 'Benutzerverwaltung', icon: Users, href: '/admin/users' },
  { name: 'Anmeldung & SSO', icon: Settings, href: '/admin/authentication' },
  { name: 'Lernpfade', icon: Route, href: '/admin/learning-pathways' },
];
export const moderationNavigation = [
  { name: 'Meldungen prüfen', icon: Flag, href: '/moderation' },
];
export const navigationItems = [...navigationGroups.flatMap(group => group.items), ...utilityNavigation];

/** Navigation visibility follows the existing Journey page's learner role. */
export function canSeeLearnerJourney(role: string | null | undefined) {
  return role === 'USER';
}

export function isNavigationActive(pathname: string, href: string, aliases: string[] = []) {
  // Drafts have their own menu item, so only one knowledge section is active.
  if (href === '/knowledgebase' && pathname.startsWith('/knowledgebase/drafts')) return false;
  if (href === '/courses' && pathname.startsWith('/courses/pathways')) return false;
  if (href === '/courses' && (pathname === '/courses/journey' || pathname.startsWith('/courses/journey/'))) return false;
  if (href === '/community' && (pathname === '/community/missions' || pathname.startsWith('/community/missions/'))) return false;
  return [href, ...aliases].some(path => pathname === path || pathname.startsWith(`${path}/`));
}
