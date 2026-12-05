import { useEffect, useState } from 'react';
import { Printer, X } from 'lucide-react';
import { Barcode128 } from './Barcode128';
import { returnsApi, RETURN_METHOD_LABELS_FR, RETURN_SHIPPING_COST_NOTICE_FR, type ReturnTicketData } from '../lib/returns';

/** Ticket de retour imprimable (ou « Enregistrer en PDF » depuis l'impression). Régénérable à volonté. */
export function ReturnTicket({ returnId, onClose }: { returnId: string; onClose: () => void }) {
  const [ticket, setTicket] = useState<ReturnTicketData | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    returnsApi.ticket(returnId).then(setTicket).catch(e => setError(e instanceof Error ? e.message : String(e)));
  }, [returnId]);

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-start justify-center overflow-y-auto p-4 print:bg-white print:p-0">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-lg print:shadow-none print:rounded-none">
        <div className="flex items-center justify-between px-4 py-3 border-b print:hidden">
          <h2 className="font-bold text-slate-900">Ticket de retour</h2>
          <div className="flex gap-2">
            <button onClick={() => window.print()} disabled={!ticket} className="flex items-center gap-1.5 px-3 py-1.5 text-sm font-semibold rounded-lg bg-brand text-white disabled:opacity-50">
              <Printer className="w-4 h-4" /> Imprimer / PDF
            </button>
            <button onClick={onClose} className="p-1.5 text-gray-500 hover:text-slate-900" aria-label="Fermer"><X className="w-5 h-5" /></button>
          </div>
        </div>
        {error && <p className="m-4 text-sm text-red-600">{error}</p>}
        {!ticket && !error && <p className="m-6 text-sm text-gray-500">Préparation du ticket…</p>}
        {ticket && (
          <div className="print-ticket p-6 space-y-4 text-slate-900" data-testid="return-ticket">
            <div className="flex justify-between items-start">
              <div>
                <p className="text-xs uppercase tracking-wide text-gray-500">KlirMarket · Retour</p>
                <p className="text-2xl font-black font-mono">{ticket.rma}</p>
                <p className="text-xs text-gray-600">Commande n° {ticket.order_id.replace(/-/g, '').slice(0, 8).toUpperCase()}</p>
              </div>
              <p className="text-[10px] text-gray-400 text-right">
                Ticket n° {ticket.ticket_count}<br />{new Date(ticket.generated_at).toLocaleString('fr-FR')}
              </p>
            </div>
            <div className="flex justify-center border-y py-3">
              <Barcode128 value={ticket.rma} height={70} moduleWidth={2} />
            </div>
            <div className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <p className="text-xs font-semibold text-gray-500 uppercase">Expéditeur</p>
                <p>{ticket.buyer_name || '—'}</p>
                {ticket.buyer_phone && <p className="text-xs">{ticket.buyer_phone}</p>}
              </div>
              <div>
                <p className="text-xs font-semibold text-gray-500 uppercase">Retour à</p>
                <p className="font-semibold">{ticket.address_label || '—'}</p>
                <p>{ticket.address || '—'}</p>
                {ticket.address_phone && <p className="text-xs">{ticket.address_phone}</p>}
              </div>
            </div>
            <div className="text-sm">
              <p className="text-xs font-semibold text-gray-500 uppercase mb-1">Articles</p>
              <ul className="list-disc pl-5">
                {ticket.items.map((i, k) => <li key={k}>{i.name} × {i.quantity}</li>)}
              </ul>
            </div>
            <div className="text-xs bg-slate-50 border rounded-lg p-3 space-y-1">
              <p className="font-semibold">Mode : {RETURN_METHOD_LABELS_FR[ticket.return_method]}</p>
              <p>1. Emballez les articles avec leurs accessoires.</p>
              <p>2. Collez ce ticket sur le colis, code-barres visible (ou écrivez {ticket.rma} en gros).</p>
              {ticket.return_method === 'courier'
                ? <p>3. Remettez le colis au livreur KlirMarket : il vous fera signer.</p>
                : <p>3. Déposez ou envoyez le colis à l’adresse ci-dessus, puis indiquez-le dans « Mes commandes ».</p>}
              {ticket.instructions && <p>Instructions : {ticket.instructions}</p>}
              <p className="text-gray-500">Le remboursement est fait après réception et vérification du produit.</p>
              <p className="font-semibold text-red-700" data-testid="ticket-shipping-notice">{RETURN_SHIPPING_COST_NOTICE_FR}</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
