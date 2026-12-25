'use client';

import { Bell, Boxes, Inbox, IndianRupee, LayoutDashboard, LifeBuoy, Package, Settings, Store, Users } from 'lucide-react';
import type { ReactNode } from 'react';
import { PortalShell, type NavItem } from '@/components/portal/shell';
import { useI18n } from '@/lib/i18n';
import { RequireRole } from '@/lib/session';

export default function DealerLayout({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const nav: NavItem[] = [
    { href: '/dealer/dashboard', label: t.portal.dashboard, icon: LayoutDashboard },
    { href: '/dealer/business', label: t.portal.business, icon: Store },
    { href: '/dealer/members', label: t.portal.members, icon: Users },
    { href: '/dealer/products', label: t.portal.products, icon: Boxes },
    { href: '/dealer/enquiries', label: t.portal.enquiries, icon: Inbox },
    { href: '/dealer/orders', label: t.portal.orders, icon: Package },
    { href: '/dealer/commissions', label: t.portal.commissions, icon: IndianRupee },
    { href: '/dealer/notifications', label: t.portal.notifications, icon: Bell },
    { href: '/dealer/support', label: t.portal.support, icon: LifeBuoy },
    { href: '/dealer/settings', label: t.portal.settings, icon: Settings },
  ];
  return (
    <RequireRole roles={['DEALER']}>
      <PortalShell nav={nav} area="Service partner" notificationsHref="/dealer/notifications">
        {children}
      </PortalShell>
    </RequireRole>
  );
}
