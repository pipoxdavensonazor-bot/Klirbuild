import { useEffect, useState } from 'react';
import { Percent } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { formatHtg } from '../lib/commerce';
import { totalCommissionDue, type CashCommissionRow } from '../lib/cash-admin';

/** Espace vendeur : commissions 8 % dues sur les ventes Cash (vue cash_commissions, RLS vendeur). */
export function SellerCashCommissions() {
  const [rows, setRows] = useState<CashCommissionRow[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase
        .from('cash_commissions')
        .select('*')
        .order('cash_received_at', { ascending: false })
        .limit(100);
      if (!cancelled) {
        setRows(error ? [] : ((data ?? []) as CashCommissionRow[]));
        setLoaded(true);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  if (!loaded || rows.length === 0) return null;
  const due = totalCommissionDue(rows);

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 sm:p-5 mb-6" data-testid="seller-cash-commissions">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <h3 className="font-bold text-slate-900 flex items-center gap-2"><Percent className="w-4 h-4 text-brand" /> Commissions sur ventes en espèces</h3>
        <span className={`text-sm font-semibold ${due > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
          {due > 0 ? `À régler : ${formatHtg(due)}` : 'Tout est réglé'}
        </span>
      </div>
      <p className="text-xs text-gray-500 mb-3">
        Pour les ventes payées en espèces, vous gardez l’argent ; la commission Klirline de 8 % est à régler à Klirline.
      </p>
      <div className="divide-y">
        {rows.map(r => (
          <div key={r.fulfillment_id} className="py-2 flex justify-between gap-2 text-xs">
            <span className="text-gray-600">
              #{r.order_id.slice(0, 8).toUpperCase()} · vente {formatHtg(Number(r.gross_amount))}
            </span>
            <span className={r.commission_status === 'due' ? 'font-semibold text-red-700' : 'text-emerald-700'}>
              {formatHtg(Number(r.commission_amount))} · {r.commission_status === 'due' ? 'due' : 'réglée'}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
