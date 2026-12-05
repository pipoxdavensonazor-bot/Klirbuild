import { supabase } from './supabase';

/** Annule une commande Cash (admin ou vendeur) via l'Edge Function cash-order-cancel. */
export async function cancelCashOrder(orderId: string, reason: string): Promise<{ email: string; already: boolean }> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error('Session expirée, reconnectez-vous.');
  const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/cash-order-cancel`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      apikey: import.meta.env.VITE_SUPABASE_ANON_KEY as string,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ orderId, reason }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) throw new Error(data.error || `Annulation impossible (HTTP ${res.status})`);
  return { email: String(data.email ?? ''), already: Boolean(data.already) };
}

export const CANCEL_EMAIL_LABELS_FR: Record<string, string> = {
  sent: 'Acheteur prévenu par e-mail.',
  skipped: 'Aucun e-mail acheteur connu : prévenez-le par téléphone.',
  failed: 'E-mail acheteur non parti : prévenez-le par téléphone.',
  not_sent_already_cancelled: 'Commande déjà annulée.',
};
