'use client';

import { BarChart3, Bell, CalendarCheck, CreditCard, Crown, FileText, Gift, Handshake, LayoutDashboard, LifeBuoy, ScrollText, Settings, ShieldCheck, ShoppingBag, Store, UserCircle, UserCog, Users } from 'lucide-react';
import type { ReactNode } from 'react';
import { PortalShell, type NavItem } from '@/components/portal/shell';
import { RequireRole } from '@/lib/session';

/** Staff navigation. Items are hidden without the matching permission; the API enforces the same rules. */
const NAV: NavItem[] = [
  { href: '/admin/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/admin/moderation', label: 'Moderation', icon: ShieldCheck, permission: 'PROFILE_MODERATION' },
  { href: '/admin/customers', label: 'Customers', icon: Users, permission: 'CUSTOMERS' },
  { href: '/admin/vendors', label: 'Vendors', icon: Store, permission: 'VENDORS' },
  { href: '/admin/dealers', label: 'Service partners', icon: Handshake, permission: 'DEALERS' },
  { href: '/admin/marketplace', label: 'Marketplace', icon: ShoppingBag, permission: 'MARKETPLACE' },
  { href: '/admin/bookings', label: 'Bookings', icon: CalendarCheck, permission: 'BOOKINGS' },
  { href: '/admin/memberships', label: 'Memberships', icon: Crown, permission: 'MEMBERSHIPS' },
  { href: '/admin/payments', label: 'Payments', icon: CreditCard, permission: 'PAYMENTS' },
  { href: '/admin/content', label: 'Website content', icon: FileText, permission: 'CONTENT' },
  { href: '/admin/support', label: 'Support', icon: LifeBuoy, permission: 'SUPPORT' },
  { href: '/admin/reports', label: 'Reports', icon: BarChart3, permission: 'REPORTS' },
  { href: '/admin/gifts', label: 'Wedding gifts', icon: Gift, permission: 'GIFTS' },
  { href: '/admin/staff', label: 'Staff and access', icon: UserCog, superOnly: true },
  { href: '/admin/audit', label: 'Audit log', icon: ScrollText, permission: 'AUDIT' },
  { href: '/admin/settings', label: 'Settings', icon: Settings, permission: 'SETTINGS' },
  { href: '/admin/notifications', label: 'Notifications', icon: Bell },
  { href: '/admin/account', label: 'My account', icon: UserCircle },
];

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <RequireRole roles={['STAFF', 'SUPER_ADMIN']}>
      <PortalShell nav={NAV} area="Admin" notificationsHref="/admin/notifications">
        {children}
      </PortalShell>
    </RequireRole>
  );
}
