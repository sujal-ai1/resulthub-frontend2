'use client';

import { usePathname } from 'next/navigation';

/** Renders the public site chrome (navbar, footer, popups) everywhere except the admin dashboard. */
export function PublicChrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  if (pathname === '/admin' || pathname.startsWith('/admin/')) return null;
  return <>{children}</>;
}
