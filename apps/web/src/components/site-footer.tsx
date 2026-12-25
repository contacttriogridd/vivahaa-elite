import Link from 'next/link';
import { getDict } from '@/lib/i18n/server';
import { serverGet, type SiteSettings } from '@/lib/server-api';
import { Logo, Ornament } from './brand';

/** Footer. Contact details appear only when an administrator has entered them in Settings. */
export async function SiteFooter() {
  const { t } = await getDict();
  const site = (await serverGet<{ settings: SiteSettings }>('/cms/site', 600))?.settings ?? {};
  const str = (k: string) => (typeof site[k] === 'string' && site[k] ? (site[k] as string) : null);
  const social = [
    ['Instagram', str('social.instagram')],
    ['Facebook', str('social.facebook')],
    ['YouTube', str('social.youtube')],
  ].filter(([, v]) => v) as [string, string][];

  return (
    <footer className="mt-24 bg-wine text-champagne">
      <div className="mx-auto max-w-7xl px-4 py-14 md:px-6">
        <div className="grid gap-10 md:grid-cols-4">
          <div className="md:col-span-1">
            <Logo light />
            <p className="mt-4 max-w-xs text-sm text-champagne/80">{t.brand.tagline}</p>
            {(str('contact.supportEmail') || str('contact.supportPhone') || str('contact.address')) && (
              <address className="mt-5 space-y-1 text-sm not-italic text-champagne/80">
                {str('contact.address') && <p className="whitespace-pre-line">{str('contact.address')}</p>}
                {str('contact.supportPhone') && <p>{str('contact.supportPhone')}</p>}
                {str('contact.supportEmail') && (
                  <p>
                    <a className="hover:text-gold" href={`mailto:${str('contact.supportEmail')}`}>
                      {str('contact.supportEmail')}
                    </a>
                  </p>
                )}
              </address>
            )}
          </div>
          <FooterCol title={t.footer.company} links={[['/about', t.nav.about], ['/membership', t.nav.membership], ['/vendors', t.nav.vendors], ['/faq', t.nav.faq], ['/contact', t.nav.contact], ['/safety-tips', t.footer.safety]]} />
          <FooterCol title={t.footer.legal} links={[['/privacy-policy', t.footer.privacy], ['/terms', t.footer.terms], ['/refund-policy', t.footer.refund], ['/cookie-policy', t.footer.cookies]]} />
          <FooterCol title={t.footer.forBusiness} links={[['/auth/register/vendor', t.footer.becomeVendor], ['/auth/register/dealer', t.footer.becomeDealer]]} />
        </div>
        <Ornament className="my-10 opacity-60" />
        <div className="flex flex-wrap items-center justify-between gap-4 text-xs text-champagne/70">
          <p>
            © {new Date().getFullYear()} Vivahaa Elite. {t.footer.rights}
          </p>
          {social.length > 0 && (
            <div className="flex gap-4">
              {social.map(([name, href]) => (
                <a key={name} href={href} target="_blank" rel="noopener noreferrer" className="hover:text-gold">
                  {name}
                </a>
              ))}
            </div>
          )}
        </div>
      </div>
    </footer>
  );
}

function FooterCol({ title, links }: { title: string; links: [string, string][] }) {
  return (
    <div>
      <h2 className="font-sans text-xs font-semibold uppercase tracking-[0.2em] text-gold">{title}</h2>
      <ul className="mt-4 space-y-2.5 text-sm">
        {links.map(([href, label]) => (
          <li key={href}>
            <Link href={href} className="text-champagne/85 hover:text-gold">
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
