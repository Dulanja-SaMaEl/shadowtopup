import type { Metadata } from 'next';
import Link from 'next/link';
import { FileText, ArrowLeft, AlertTriangle, Home, ChevronRight } from 'lucide-react';
import {
  SITE_NAME,
  createCanonicalUrl,
  generateBreadcrumbSchema,
} from '@/lib/seo';

export const metadata: Metadata = {
  title: 'Terms of Service | Shadow Store',
  description:
    'Terms of Service and legal disclosures for Shadow Store gaming recharge and reseller platform. Read our digital fulfillment and account verification terms.',
  alternates: {
    canonical: createCanonicalUrl('/terms'),
  },
  openGraph: {
    title: `Terms of Service | ${SITE_NAME}`,
    description: 'Terms of service and digital fulfillment policy.',
    url: createCanonicalUrl('/terms'),
    type: 'website',
    siteName: SITE_NAME,
    images: ['/og-image.png'],
  },
  twitter: {
    card: 'summary_large_image',
    title: `Terms of Service | ${SITE_NAME}`,
    description: 'Terms of service and digital fulfillment policy.',
    images: ['/og-image.png'],
  },
};

export default function TermsPage() {
  const breadcrumbSchema = generateBreadcrumbSchema([
    { name: 'Home', path: '/' },
    { name: 'Terms of Service', path: '/terms' },
  ]);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbSchema) }}
      />

      <div className="max-w-4xl mx-auto px-4 py-8 space-y-8 text-slate-300">
        <nav
          aria-label="Breadcrumb"
          className="flex items-center gap-2 text-xs font-mono text-slate-400 border-b border-purple-950/30 pb-4"
        >
          <Link href="/" className="hover:text-cyan-400 flex items-center gap-1 transition-colors">
            <Home className="w-3.5 h-3.5" /> Home
          </Link>
          <ChevronRight className="w-3.5 h-3.5 text-slate-600" />
          <span className="text-cyan-400 font-bold">Terms of Service</span>
        </nav>

        <div className="space-y-3 border-b border-slate-800 pb-6">
          <div className="flex items-center gap-2 text-cyan-400 text-xs font-mono font-bold uppercase tracking-wider">
            <FileText className="w-4 h-4" /> Legal Documentation
          </div>
          <h1 className="text-3xl font-black text-white uppercase">Terms of Service</h1>
          <p className="text-xs text-slate-400 font-mono">Last revised: November 2026</p>
        </div>

        <div className="p-5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs font-mono flex items-start gap-3 leading-relaxed">
          <AlertTriangle className="w-5 h-5 shrink-0 text-amber-400 mt-0.5" />
          <div className="space-y-1.5">
            <strong className="text-white block text-sm">IMPORTANT LEGAL DISCLAIMER & NON-AFFILIATION NOTICE:</strong>
            <p>
              Shadow Store (<span className="text-white">shadowstorelk.com</span>) is an independent third-party recharge platform and digital reseller. Shadow Store is <strong className="text-white">NOT affiliated with, associated with, authorized by, sponsored by, or endorsed by Garena International, Sea Limited, Krafton, Moonton, or any of their affiliates or subsidiaries</strong>.
            </p>
            <p className="text-[11px] text-amber-200/90">
              All registered trademarks, game titles, character names, and logos (including &ldquo;Free Fire&rdquo; and &ldquo;Garena&rdquo;) are the exclusive intellectual property of their respective trademark owners. Their reference on this website constitutes nominative fair use solely to identify the destination software for digital redemptions.
            </p>
          </div>
        </div>

        <div className="space-y-8 text-sm leading-relaxed">
          <section className="space-y-2.5">
            <h2 className="text-lg font-bold text-white">1. Service Scope & Digital Fulfillment</h2>
            <p>
              Shadow Store facilitates automated top-ups for digital gaming credits, diamond packages, passes, and memberships via legitimate prepaid distributor redemption channels (such as Garena Shells). By submitting an order or depositing funds, you warrant that you are the rightful account holder of the target Player UID or possess explicit authorization from the owner to purchase top-ups on their behalf.
            </p>
          </section>

          <section className="space-y-2.5">
            <h2 className="text-lg font-bold text-white">2. Player UID Verification & Credential Privacy</h2>
            <p>
              Shadow Store operates strictly on a <strong className="text-white">&ldquo;No Password Required&rdquo;</strong> basis. We will never ask for your game account password, social login credentials, or verification codes. Deliveries are processed exclusively using numeric Player UIDs.
            </p>
            <p className="text-xs text-slate-400">
              Our system provides real-time in-game nickname verification before payment dispatch. It is the customer&apos;s sole responsibility to confirm that the displayed in-game nickname matches the intended recipient. Once digital credits are successfully dispatched to the submitted Player UID, the delivery is final, irreversible, and permanent.
            </p>
          </section>

          <section className="space-y-2.5">
            <h2 className="text-lg font-bold text-white">3. Irrevocability of Digital Delivery & Anti-Chargeback Policy</h2>
            <p>
              Under Sri Lankan consumer laws and international digital commerce standards, intangible digital goods fulfilled in real-time cannot be returned or revoked. Any customer who initiates a payment dispute, bank chargeback, or false fraud report after receiving confirmed diamond delivery acknowledges that:
            </p>
            <ul className="list-disc list-inside space-y-1 text-xs text-slate-300 pl-2">
              <li>Shadow Store retains cryptographic transaction logs, IP logs, Player UID delivery receipts, and gateway confirmations.</li>
              <li>Filing a fraudulent dispute constitutes financial fraud and will result in immediate permanent blacklisting across our platform and network.</li>
              <li>All transaction evidence will be submitted to the payment gateway, issuing bank, and relevant legal authorities.</li>
            </ul>
          </section>

          <section className="space-y-2.5">
            <h2 className="text-lg font-bold text-white">4. Shadow Wallet & Automated Failsafe Refunds</h2>
            <p>
              Credits added to your Shadow Wallet balance can be used to instantly fulfill gaming packages at retail or reseller rates. In the rare event that an automated top-up cannot be fulfilled due to provider maintenance or out-of-stock items, 100% of the purchase amount is automatically and instantaneously refunded back to your Shadow Wallet balance.
            </p>
          </section>

          <section className="space-y-2.5">
            <h2 className="text-lg font-bold text-white">5. Reseller Partner Code of Conduct</h2>
            <p>
              Registered Standard, Elite, and Diamond resellers act as independent commercial vendors. Resellers are strictly prohibited from misrepresenting themselves as official employees, agents, or representatives of Shadow Store or game publishers. Resellers are solely responsible for managing their end-customer communications.
            </p>
          </section>

          <section className="space-y-2.5">
            <h2 className="text-lg font-bold text-white">6. Prohibition of Malicious Reporting, Defamation & Extortion</h2>
            <p>
              Any user, entity, or competitor who submits fabricated reports, extortion threats, defamatory reviews, or malicious third-party abuse tickets against Shadow Store to payment gateways (Dialog Axiata, Genie Business), hosting providers, or game publishers after receiving lawful digital delivery agrees to be held liable for damages, including lost revenue, legal fees, and reputational injury under the laws of Sri Lanka.
            </p>
          </section>

          <section className="space-y-2.5">
            <h2 className="text-lg font-bold text-white">7. Limitation of Liability & Third-Party Platform Terms</h2>
            <p>
              While all top-ups are fulfilled through genuine distributor vouchers and shells with zero history of negative diamonds, customers acknowledge that games are operated by third-party publishers (such as Garena). Shadow Store is not liable for actions taken by game publishers regarding in-game account suspensions, game updates, server rollbacks, or changes to third-party publisher policies.
            </p>
          </section>

          <section className="space-y-2.5">
            <h2 className="text-lg font-bold text-white">8. Governing Law & Jurisdiction</h2>
            <p>
              These Terms of Service are governed by and construed in accordance with the laws of the Democratic Socialist Republic of Sri Lanka. Any legal disputes arising out of or in connection with the platform shall be submitted to the exclusive jurisdiction of the competent courts of Sri Lanka.
            </p>
          </section>
        </div>
      </div>
    </>
  );
}
