'use client';

import Link from 'next/link';
import { useSession } from '@/lib/sites-auth/react';
import { navigationArtwork } from '@/lib/navigation-artwork';
import { ThemeToggle } from '@/components/theme-toggle';
import { ForgeWorkbench } from '@/components/landing/ForgeWorkbench';
import { SparkEntry } from '@/components/spark-entry';
import { ForgeBrandMark } from '@/components/forge-brand-mark';
import styles from './home.module.css';

const areas = [
  { title: 'Community', description: 'Fragen stellen. Erfahrungen teilen.', href: '/community' },
  { title: 'Kurse', description: 'Schritt für Schritt Neues lernen.', href: '/courses' },
  { title: 'Wissensdatenbank', description: 'Anleitungen und Antworten finden.', href: '/knowledgebase' },
  { title: 'Projekte', description: 'Arbeiten zeigen. Feedback bekommen.', href: '/showcases' },
  { title: 'Mitglieder', description: 'Menschen mit deinen Interessen treffen.', href: '/members' },
  { title: 'Events', description: 'Termine entdecken und teilnehmen.', href: '/events' },
];

export default function Home() {
  const { data: session } = useSession();

  return (
    <div className={styles.page}>
      <a href="#page-content" className="skip-link">Zum Inhalt springen</a>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <Link href="/" className={styles.brand} aria-label="ForgeCommunity Startseite">
            <ForgeBrandMark />
            <span>Forge<span className={styles.brandCommunity}>Community</span></span>
          </Link>
          <nav aria-label="Startseite" className={styles.headerNav}>
            <a href="#bereiche">Bereiche</a>
            <Link href="/about">Über uns</Link>
          </nav>
          <div className={styles.headerActions}>
            <ThemeToggle />
            <Link className={styles.signIn} href={session ? '/dashboard' : '/login'}>{session ? 'Übersicht' : 'Anmelden'}</Link>
          </div>
        </div>
      </header>

      <main id="page-content" tabIndex={-1}>
        <section className={styles.hero} aria-labelledby="home-title">
          <div className={styles.heroCopy}>
            <h1 id="home-title" className={styles.title}>Lernen.<br /><span>Machen.</span><br />Weitergeben.</h1>
            <p className={styles.intro}>Kurse, Menschen und Ideen für dein nächstes Projekt.</p>
            <div className={styles.heroActions}>
              <Link className={styles.primaryAction} href={session ? '/dashboard' : '/register'}>
                {session ? 'Zur Übersicht' : 'Konto erstellen'}
              </Link>
              <a href="#bereiche" className={styles.explore}>Bereiche ansehen</a>
            </div>
          </div>
          <div className={styles.heroScene}>
            <ForgeWorkbench />
            <SparkEntry className={styles.heroSpark} />
          </div>
        </section>

        <section id="bereiche" className={styles.areas} aria-labelledby="areas-title">
          <div className={styles.sectionIntro}>
            <h2 id="areas-title">Bereiche entdecken</h2>
          </div>
          <nav aria-label="Bereiche" className={styles.areaGrid}>
            {areas.map(area => (
              <Link key={area.href} href={session ? area.href : `/login?callbackUrl=${encodeURIComponent(area.href)}`} className={styles.areaLink}>
                <img className={styles.areaIcon} src={'/images/navigation/' + navigationArtwork[area.href as keyof typeof navigationArtwork] + '.webp'} width="48" height="48" alt="" />
                <span className={styles.areaCopy}>
                  <span className={styles.areaTitle}>{area.title}</span>
                  <span className={styles.areaDescription}>{area.description}</span>
                </span>
              </Link>
            ))}
          </nav>
        </section>
      </main>

      <footer className={styles.footer}>
        <div className={styles.footerInner}>
          <span>ForgeCommunity</span>
          <Link href="/about">Über uns</Link>
        </div>
      </footer>
    </div>
  );
}
