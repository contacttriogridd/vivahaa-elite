'use client';

import { Bell, Bookmark, CalendarCheck, CalendarHeart, Crown, Heart, HeartHandshake, Inbox, LayoutDashboard, LifeBuoy, MessageCircle, Package, Receipt, Settings, ShieldCheck, UserRound } from 'lucide-react';
import type { ReactNode } from 'react';
import { PortalShell, type NavItem } from '@/components/portal/shell';
import { useI18n } from '@/lib/i18n';
import { RequireRole } from '@/lib/session';

export default function CustomerLayout({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const nav: NavItem[] = [
    { href: '/customer/dashboard', label: t.portal.dashboard, icon: LayoutDashboard },
    { href: '/customer/profile', label: t.portal.profile, icon: UserRound },
    { href: '/customer/matches', label: t.portal.matches, icon: Heart },
    { href: '/customer/interests', label: t.portal.interests, icon: HeartHandshake },
    { href: '/customer/shortlist', label: t.portal.shortlist, icon: Bookmark },
    { href: '/customer/messages', label: t.portal.messages, icon: MessageCircle },
    { href: '/customer/membership', label: t.portal.membership, icon: Crown },
    { href: '/customer/planner', label: t.portal.planner, icon: CalendarHeart },
    { href: '/customer/enquiries', label: t.portal.enquiries, icon: Inbox },
    { href: '/customer/bookings', label: t.portal.bookings, icon: CalendarCheck },
    { href: '/customer/orders', label: t.portal.orders, icon: Package },
    { href: '/customer/payments', label: t.portal.payments, icon: Receipt },
    { href: '/customer/notifications', label: t.portal.notifications, icon: Bell },
    { href: '/customer/privacy', label: 'Privacy', icon: ShieldCheck },
    { href: '/customer/support', label: t.portal.support, icon: LifeBuoy },
    { href: '/customer/settings', label: t.portal.settings, icon: Settings },
  ];
  return (
    <RequireRole roles={['CUSTOMER']}>
      <PortalShell nav={nav} area="Member" notificationsHref="/customer/notifications">
        {children}
      </PortalShell>
    </RequireRole>
  );
}
