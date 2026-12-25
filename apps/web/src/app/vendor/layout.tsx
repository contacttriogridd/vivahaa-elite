'use client';

import { Bell, CalendarCheck, CalendarDays, Images, Inbox, LayoutDashboard, LifeBuoy, Settings, Star, Store, Tags } from 'lucide-react';
import type { ReactNode } from 'react';
import { PortalShell, type NavItem } from '@/components/portal/shell';
import { useI18n } from '@/lib/i18n';
import { RequireRole } from '@/lib/session';

export default function VendorLayout({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const nav: NavItem[] = [
    { href: '/vendor/dashboard', label: t.portal.dashboard, icon: LayoutDashboard },
    { href: '/vendor/business', label: t.portal.business, icon: Store },
    { href: '/vendor/services', label: t.portal.services, icon: Tags },
    { href: '/vendor/portfolio', label: t.portal.portfolio, icon: Images },
    { href: '/vendor/availability', label: t.portal.availability, icon: CalendarDays },
    { href: '/vendor/enquiries', label: t.portal.enquiries, icon: Inbox },
    { href: '/vendor/bookings', label: t.portal.bookings, icon: CalendarCheck },
    { href: '/vendor/reviews', label: t.portal.reviews, icon: Star },
    { href: '/vendor/notifications', label: t.portal.notifications, icon: Bell },
    { href: '/vendor/support', label: t.portal.support, icon: LifeBuoy },
    { href: '/vendor/settings', label: t.portal.settings, icon: Settings },
  ];
  return (
    <RequireRole roles={['VENDOR']}>
      <PortalShell nav={nav} area="Vendor" notificationsHref="/vendor/notifications">
        {children}
      </PortalShell>
    </RequireRole>
  );
}
