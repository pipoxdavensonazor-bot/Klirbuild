import { ArrowLeft } from 'lucide-react';
import { useEffect } from 'react';
import type { LegalSlug } from '../lib/routing';
import { applyHomeSeo, applyLegalSeo } from '../lib/seo';
import { formatSupportWhatsAppDisplay, supportWhatsAppUrl } from '../lib/whatsapp';

const PAGES: Record<
  LegalSlug,
  { title: string; body: string[] }
> = {
  cgv: {
    title: 'Conditions générales de vente',
    body: [
      'KlirMarket (Klirline Inc.) est une marketplace multi-vendeurs en Haïti. Les prix sont en HTG. Le paiement peut être effectué par carte (Stripe), par HPay ou en espèces (Cash), selon les moyens activés au moment de la commande. La commande peut être livrée à l’adresse indiquée (frais selon le département) ou retirée chez le vendeur (sans frais de livraison), selon les options proposées.',
      'Pour un paiement en ligne (carte ou HPay), la commande est placée sous séquestre jusqu’à confirmation de livraison. Pour un paiement en espèces, le montant est remis directement au vendeur au retrait ou à la livraison, et le vendeur confirme la réception sur KlirMarket. La commission plateforme est de 8 % du montant marchandise (hors frais de livraison).',
      'Les vendeurs doivent valider un KYC (pièce d’identité + selfie + preuve Mairie) avant de publier des produits.',
      'Contact : Contact@klirline.ca',
    ],
  },
  confidentialite: {
    title: 'Confidentialité',
    body: [
      'Nous collectons les données nécessaires au compte, à la livraison et au paiement (nom, téléphone, adresse, email).',
      'Les documents KYC vendeur sont stockés de façon privée et accessibles à l’équipe Klirline pour vérification.',
      'Les paiements carte sont traités par Stripe et les paiements HPay par HPay. Les paiements en espèces sont remis au vendeur. Klirline ne stocke pas les numéros de carte complets.',
      'Pour toute demande d’accès ou de suppression : Contact@klirline.ca',
    ],
  },
  litiges: {
    title: 'Litiges & réclamations',
    body: [
      'Si un article ne correspond pas à l’annonce, contactez le support WhatsApp sous 48 h après confirmation de livraison.',
      'Klirline et le vendeur examinent la demande avant remboursement, échange ou rejet motivé.',
      'Pour un paiement en ligne, les fonds en séquestre peuvent être retenus pendant l’examen du litige.',
    ],
  },
  retours: {
    title: 'Retours sous 48 h',
    body: [
      'Les retours sont acceptés sous 48 h après confirmation de livraison lorsque l’article reçu ne correspond pas à l’annonce.',
      'Ouvrez une réclamation via WhatsApp support en indiquant le numéro de commande et des photos.',
      'Le remboursement, s’il est accordé, suit le moyen de paiement d’origine lorsque possible.',
    ],
  },
  sequestre: {
    title: 'Séquestre',
    body: [
      'Pour un paiement en ligne (carte ou HPay), votre paiement est conservé jusqu’à confirmation de livraison (preuve photo / signature côté vendeur).',
      'Le vendeur n’est crédité qu’après cette étape, moins la commission Klirline (8 %).',
      'En cas de litige ouvert dans les délais, le séquestre peut être prolongé jusqu’à décision.',
      'Le séquestre ne s’applique pas au paiement en espèces : le montant est remis directement au vendeur, qui en confirme la réception.',
    ],
  },
};

type LegalPageProps = {
  slug: LegalSlug;
  onBack: () => void;
  onNavigateLegal: (slug: LegalSlug) => void;
};

export function LegalPage({ slug, onBack, onNavigateLegal }: LegalPageProps) {
  const page = PAGES[slug];
  const others = (Object.keys(PAGES) as LegalSlug[]).filter(s => s !== slug);

  useEffect(() => {
    applyLegalSeo(slug, page.title);
    return () => {
      applyHomeSeo();
    };
  }, [slug, page.title]);

  return (
    <div className="max-w-3xl mx-auto px-4 py-10">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 text-sm text-brand hover:text-brand-mid mb-6"
      >
        <ArrowLeft className="w-4 h-4" />
        Retour boutique
      </button>
      <h1 className="text-3xl font-display font-bold text-brand-dark mb-6">{page.title}</h1>
      <div className="space-y-4 text-slate-700 leading-relaxed">
        {page.body.map(p => (
          <p key={p.slice(0, 40)}>{p}</p>
        ))}
      </div>
      <p className="mt-6">
        <a
          href={supportWhatsAppUrl('fr')}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center text-sm font-semibold text-brand hover:text-brand-mid"
        >
          Aide WhatsApp {formatSupportWhatsAppDisplay()}
        </a>
      </p>
      <div className="mt-10 pt-6 border-t border-gray-200 flex flex-wrap gap-3">
        {others.map(s => (
          <button
            key={s}
            type="button"
            onClick={() => onNavigateLegal(s)}
            className="text-sm text-brand underline underline-offset-2 hover:text-brand-mid"
          >
            {PAGES[s].title}
          </button>
        ))}
      </div>
    </div>
  );
}
