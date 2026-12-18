'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ThemeToggle } from './ThemeToggle';
import { useState, useRef, useEffect } from 'react';
import { useCollege, College, COLLEGE_LABELS } from './CollegeProvider';

// The brand mark links home, so "Home" isn't repeated in the bar.
// `inline` links sit in the desktop bar: tier 1 from lg (1024px), tier 2 from xl (1280px).
// Below lg every link lives in the menu panel instead.
const navLinks = [
  { href: '/result', label: 'Results', tier: 1 },
  { href: '/analytics', label: 'Analytics', tier: 1 },
  { href: '/profile', label: 'Profile', tier: 1 },
  { href: '/subjects', label: 'Subjects', tier: 1 },
  { href: '/compare', label: 'Compare', tier: 1 },
  { href: '/battle', label: 'Battle', tier: 1 },
  { href: '/wrapped', label: 'Wrapped', tier: 2 },
  { href: '/twin', label: 'Twin', tier: 2 },
  { href: '/bulk', label: 'Bulk', tier: 2 },
  { href: '/tools/cgpa-calculator', label: 'CGPA Calc', tier: 2 },
  { href: '/about', label: 'About', tier: 2 },
];

const collegeOptions: { id: College; color: string }[] = [
  { id: 'nsut', color: '#0EA5E9' },
  { id: 'dtu', color: '#6366F1' },
  { id: 'igdtuw', color: '#10B981' },
];

const barVisibility: Record<number, string> = {
  1: 'hidden lg:inline-flex',
  2: 'hidden xl:inline-flex',
};

// The menu panel holds whatever the bar can't fit at the current width.
const panelVisibility: Record<number, string> = {
  1: 'lg:hidden',
  2: 'xl:hidden',
};

function CollegeSwitch() {
  const { college, setCollege } = useCollege();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const current = collegeOptions.find(c => c.id === college)!;

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen(o => !o)}
        aria-label={`College: ${COLLEGE_LABELS[college]}. Change college`}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="flex items-center gap-1 text-xs font-bold px-2 h-9 rounded-lg border cursor-pointer transition-all duration-200"
        style={{
          borderColor: 'var(--accent)',
          backgroundColor: 'var(--accent-light)',
          color: 'var(--accent)',
        }}
      >
        <span
          className="w-2 h-2 rounded-full shrink-0"
          style={{ backgroundColor: current.color }}
        />
        <span className="truncate">{COLLEGE_LABELS[college]}</span>
        <svg
          width="12" height="12" viewBox="0 0 24 24" fill="none"
          stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
          className={`transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>

      {open && (
        <div
          className="absolute right-0 mt-2 w-44 rounded-xl border overflow-hidden shadow-lg animate-in fade-in slide-in-from-top-2 duration-200"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border)',
          }}
        >
          {collegeOptions.map(c => {
            const isActive = college === c.id;
            return (
              <button
                key={c.id}
                onClick={() => { setCollege(c.id); setOpen(false); }}
                className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left text-sm font-medium transition-colors duration-150"
                style={{
                  backgroundColor: isActive ? 'var(--accent-light)' : undefined,
                  color: isActive ? 'var(--accent)' : 'var(--text-secondary)',
                }}
                onMouseEnter={e => {
                  if (!isActive) e.currentTarget.style.backgroundColor = 'var(--accent-light)';
                }}
                onMouseLeave={e => {
                  if (!isActive) e.currentTarget.style.backgroundColor = '';
                }}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: c.color }}
                />
                {COLLEGE_LABELS[c.id]}
                {isActive && (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="ml-auto" style={{ color: 'var(--accent)' }}>
                    <path d="M20 6L9 17l-5-5" />
                  </svg>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function Navbar() {
  const pathname = usePathname();
  // The menu is "open for a path": navigating anywhere (incl. browser back) closes it, no effect needed.
  const [menuPath, setMenuPath] = useState<string | null>(null);
  const menuOpen = menuPath === pathname;
  const setMenuOpen = (open: boolean | ((o: boolean) => boolean)) =>
    setMenuPath(typeof open === 'function' ? (open(menuOpen) ? pathname : null) : open ? pathname : null);
  const { college } = useCollege();

  const isLinkActive = (href: string) => pathname === href || pathname.startsWith(href + '/');

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuPath(null); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  return (
    <header
      className="sticky top-0 z-50 w-full border-b backdrop-blur-md"
      style={{ backgroundColor: 'color-mix(in srgb, var(--surface) 88%, transparent)', borderColor: 'var(--border)' }}
    >
      <div className="max-w-7xl mx-auto px-3 sm:px-6 h-14 flex items-center gap-3">
        {/* Brand mark — doubles as the Home link */}
        <Link
          href="/"
          aria-label={`ResultHub ${COLLEGE_LABELS[college]} home`}
          className="shrink-0 flex items-center text-[15px] sm:text-base leading-none tracking-tight"
          style={{ fontFamily: 'var(--font-bungee), Bungee, sans-serif', color: 'var(--text-primary)' }}
        >
          RESULTHUB<span style={{ color: 'var(--accent)' }}>{COLLEGE_LABELS[college]}</span>
        </Link>

        {/* Inline links (desktop) */}
        <nav aria-label="Main" className="hidden lg:flex items-center gap-0.5 min-w-0 ml-2">
          {navLinks.map(link => {
            const active = isLinkActive(link.href);
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? 'page' : undefined}
                className={`rh-nav-link whitespace-nowrap shrink-0 ${barVisibility[link.tier]}`}
                style={active ? { color: 'var(--accent)', backgroundColor: 'var(--accent-light)', fontWeight: 600 } : undefined}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>

        {/* Right: college selector + theme toggle + menu */}
        <div className="flex items-center gap-1.5 ml-auto shrink-0">
          <CollegeSwitch />
          <ThemeToggle />
          <button
            className="xl:hidden flex items-center justify-center w-9 h-9 rounded-lg transition-colors"
            onClick={() => setMenuOpen(o => !o)}
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={menuOpen}
            aria-controls="rh-nav-panel"
            style={{ color: 'var(--text-secondary)', backgroundColor: menuOpen ? 'var(--background)' : undefined }}
          >
            {menuOpen ? (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            ) : (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <line x1="4" y1="7" x2="20" y2="7" /><line x1="4" y1="12" x2="20" y2="12" /><line x1="4" y1="17" x2="20" y2="17" />
              </svg>
            )}
          </button>
        </div>
      </div>

      {/* Menu panel — only the links the bar can't fit at this width */}
      {menuOpen && (
        <div
          id="rh-nav-panel"
          className="xl:hidden border-t animate-in fade-in slide-in-from-top-1 duration-150"
          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
        >
          <nav aria-label="Main menu" className="max-w-7xl mx-auto px-3 sm:px-6 py-3 grid grid-cols-2 sm:grid-cols-3 gap-1">
            {navLinks.map(link => {
              const active = isLinkActive(link.href);
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  aria-current={active ? 'page' : undefined}
                  className={`px-3 py-2.5 rounded-lg text-sm font-medium transition-colors hover:bg-[var(--background)] ${panelVisibility[link.tier]}`}
                  style={active
                    ? { color: 'var(--accent)', backgroundColor: 'var(--accent-light)', fontWeight: 600 }
                    : { color: 'var(--text-secondary)' }}
                  onClick={() => setMenuOpen(false)}
                >
                  {link.label}
                </Link>
              );
            })}
          </nav>
        </div>
      )}
    </header>
  );
}
