import { useEffect, useRef, useState } from 'react';
import {
  X, ShoppingBag, CheckCircle, AlertCircle, ExternalLink, Smartphone,
  ArrowRight, MapPin, CreditCard, Banknote, Store, Truck,
} from 'lucide-react';
import { HAITI_DEPARTMENTS, type Address, type CartItem, type Product } from '../lib/supabase';
import { getDisplayPrice, supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { KLIRLINE_COMMISSION_RATE, formatHtg, getShippingFee } from '../lib/commerce';
import { PAYMENTS } from '../lib/brand';
import { useI18n } from '../i18n';
import { orderPaidWhatsAppUrl } from '../lib/whatsapp';
import type { MoncashBrowserReturn } from '../lib/moncash-return';
import type { HpayBrowserReturn } from '../lib/hpay-return';
import { convertHtgToCharge } from '../../supabase/functions/_shared/hpay-fx.ts';

interface CheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  cartItems: (CartItem & { product: Product })[];
  cartTotal: number;
  onSuccess: () => void;
  /** Returning from Stripe Checkout */
  stripeReturn?: { orderId: string; sessionId: string | null; guestToken?: string | null } | null;
  onStripeReturnHandled?: () => void;
  /** Returning from NatCash callback */
  natcashReturn?: { orderId: string; guestToken?: string | null } | null;
  onNatcashReturnHandled?: () => void;
  /** Browser return from MonCash. The query is not a receipt; verify calls the server. */
  moncashReturn?: MoncashBrowserReturn | null;
  onMoncashReturnHandled?: () => void;
  /** Browser return from HPay. The query is not a receipt; verify calls the server. */
  hpayReturn?: HpayBrowserReturn | null;
  onHpayReturnHandled?: () => void;
  /** Resume wallet payment after same-window redirect */
  walletResume?: { orderId: string; method: 'hpay' | 'moncash' | 'natcash' } | null;
  onWalletResumeHandled?: () => void;
}

type Step = 'summary' | 'processing' | 'awaiting' | 'success' | 'error';
/** moncash / natcash : gardés pour les retours de paiement des commandes existantes, plus proposés. */
type PayMethod = 'hpay' | 'stripe' | 'cash' | 'moncash' | 'natcash';
type DeliveryMethod = 'shipping' | 'pickup';

type PickupShop = {
  seller_id: string;
  business_name: string | null;
  /** Adresse de retrait saisie par le vendeur (jamais l'adresse KYC). */
  pickup_address: string | null;
  pickup_instructions: string | null;
  city: string | null;
  department: string | null;
};

/** Logos Stripe (cartes + wallets). SVG locaux : activemerchant/payment_icons (MIT), badge Link maison. */
const STRIPE_LOGOS: { src: string; alt: string }[] = [
  { src: '/payment-icons/visa.svg', alt: 'Visa' },
  { src: '/payment-icons/master.svg', alt: 'Mastercard' },
  { src: '/payment-icons/american_express.svg', alt: 'American Express' },
  { src: '/payment-icons/discover.svg', alt: 'Discover' },
  { src: '/payment-icons/apple_pay.svg', alt: 'Apple Pay' },
  { src: '/payment-icons/google_pay.svg', alt: 'Google Pay' },
  { src: '/payment-icons/link.svg', alt: 'Link' },
];

type ShipForm = {
  shipping_full_name: string;
  shipping_phone: string;
  shipping_street: string;
  shipping_city: string;
  shipping_department: string;
};

const EMPTY_SHIP: ShipForm = {
  shipping_full_name: '',
  shipping_phone: '',
  shipping_street: '',
  shipping_city: '',
  shipping_department: '',
};


type HpaySdk = {
  monter: (target: string, opts: {
    session: string;
    onSucces?: (r: { transaction_id?: string; status?: string }) => void;
    onAnnulation?: () => void;
    onErreur?: (r: { message?: string }) => void;
  }) => void;
};

/** Optional embed. Off by default (PAYMENTS.hpayEmbed). Never treats onSucces as paid. */
async function mountHpayEmbed(sessionId: string): Promise<void> {
  const holderId = 'hpay-paiement';
  if (!document.getElementById(holderId)) {
    const el = document.createElement('div');
    el.id = holderId;
    document.body.appendChild(el);
  }
  const existing = document.querySelector('script[data-hpay-sdk]');
  if (!existing) {
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://pay.hpay.cash/sdk/hpay.js';
      script.async = true;
      script.dataset.hpaySdk = '1';
      script.onload = () => resolve();
      script.onerror = () => reject(new Error('SDK HPay indisponible.'));
      document.head.appendChild(script);
    });
  }
  const sdk = (window as unknown as { HPay?: HpaySdk }).HPay;
  if (!sdk?.monter) throw new Error('SDK HPay indisponible.');
  sdk.monter('#hpay-paiement', { session: sessionId });
}

/** Display estimate — server uses STRIPE_HTG_PER_USD (default 132). */
const HTG_PER_USD_HINT = 132;

export const CheckoutModal = ({
  isOpen,
  onClose,
  cartItems,
  cartTotal,
  onSuccess,
  stripeReturn = null,
  onStripeReturnHandled,
  natcashReturn = null,
  onNatcashReturnHandled,
  moncashReturn = null,
  onMoncashReturnHandled,
  hpayReturn = null,
  onHpayReturnHandled,
  walletResume = null,
  onWalletResumeHandled,
}: CheckoutModalProps) => {
  const { session, user } = useAuth();
  const { t, locale } = useI18n();
  const [step, setStep] = useState<Step>('summary');
  const [errorMsg, setErrorMsg] = useState('');
  const [orderId, setOrderId] = useState('');
  const [ship, setShip] = useState<ShipForm>(EMPTY_SHIP);
  const [waSellerUrl, setWaSellerUrl] = useState<string | null>(null);
  const [payMethod, setPayMethod] = useState<PayMethod>('stripe');
  /** L'acheteur a choisi lui-même : on ne bascule plus automatiquement vers HPay. */
  const payPickedRef = useRef(false);
  const pickPayMethod = (m: PayMethod) => {
    payPickedRef.current = true;
    setPayMethod(m);
  };
  const [delivery, setDelivery] = useState<DeliveryMethod>('shipping');
  const [pickupShops, setPickupShops] = useState<PickupShop[] | null>(null);
  const [cashOrder, setCashOrder] = useState<{ total: number; delivery: DeliveryMethod } | null>(null);
  const [guestEmail, setGuestEmail] = useState('');
  const [guestToken, setGuestToken] = useState<string | null>(null);
  const [moncashTransactionId, setMoncashTransactionId] = useState<string | null>(null);
  const [hpaySessionId, setHpaySessionId] = useState<string | null>(null);
  const [hpayRate, setHpayRate] = useState<number | null>(null);
  /** Devise renvoyée par /hpay-payment/rate (HPAY_CURRENCY côté serveur), jamais codée en dur. */
  const [hpayCurrency, setHpayCurrency] = useState<string | null>(null);
  const [hpayRateStatus, setHpayRateStatus] = useState<'idle' | 'loading' | 'ok' | 'unavailable' | 'soon'>('idle');
  /** HPay sélectionnable : drapeau serveur /hpay-payment/rate (available) + taux valide. */
  const hpaySelectable = PAYMENTS.hpay && hpayRateStatus === 'ok';

  const sellerCount = new Set(
    cartItems.map(i => i.product.seller_id).filter((id): id is string => Boolean(id)),
  ).size;
  const singleSeller = sellerCount <= 1;
  const pickupAllowed = singleSeller;
  const cashAllowed = PAYMENTS.cash && singleSeller;
  // Affichage seulement : checkout-create recalcule les frais (0 en retrait).
  const shippingFee = delivery === 'pickup' ? 0 : getShippingFee(ship.shipping_department);
  const grandTotal = cartTotal + shippingFee;
  const usdEstimate = (grandTotal / HTG_PER_USD_HINT).toFixed(2);
  const hpayChargeDisplay = hpayRate != null && hpayCurrency
    ? convertHtgToCharge(grandTotal, hpayRate)
    : { ok: false as const };

  useEffect(() => {
    if (!isOpen || cartItems.length === 0) return;
    let cancelled = false;
    const ids = [...new Set(cartItems.map(i => i.product_id))].slice(0, 50);
    void supabase
      .rpc('get_pickup_shops', { p_product_ids: ids })
      .then(({ data, error }) => {
        if (cancelled) return;
        setPickupShops(error ? [] : ((data as PickupShop[] | null) ?? []));
      });
    return () => { cancelled = true; };
  }, [isOpen, cartItems]);

  useEffect(() => {
    if (!pickupAllowed && delivery === 'pickup') setDelivery('shipping');
    if (!cashAllowed && payMethod === 'cash') setPayMethod(hpaySelectable ? 'hpay' : 'stripe');
  }, [pickupAllowed, cashAllowed, delivery, payMethod, hpaySelectable]);

  // Stripe par défaut ; HPay seulement si le serveur le déclare disponible (preview / live).
  useEffect(() => {
    if (step !== 'summary') return;
    if (hpaySelectable && !payPickedRef.current && payMethod === 'stripe') setPayMethod('hpay');
    if (!hpaySelectable && payMethod === 'hpay' && hpayRateStatus !== 'loading' && hpayRateStatus !== 'idle') {
      setPayMethod('stripe');
    }
  }, [hpaySelectable, hpayRateStatus, payMethod, step]);

  useEffect(() => {
    if (!isOpen || !PAYMENTS.hpay) return;
    let cancelled = false;
    setHpayRateStatus('loading');
    const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/hpay-payment/rate`;
    fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${session?.access_token || import.meta.env.VITE_SUPABASE_ANON_KEY}`,
        apikey: import.meta.env.VITE_SUPABASE_ANON_KEY as string,
      },
    })
      .then(async (res) => {
        if (!res.ok) throw new Error('rate');
        const data = await res.json() as { rate?: unknown; currency?: unknown; available?: unknown };
        if (data?.available === false) {
          if (!cancelled) {
            setHpayRate(null);
            setHpayCurrency(null);
            setHpayRateStatus('soon');
          }
          return;
        }
        const rate = Number(data?.rate);
        if (!Number.isFinite(rate) || rate <= 0) throw new Error('rate');
        const currency = typeof data?.currency === 'string' ? data.currency.trim().toUpperCase() : '';
        if (!/^[A-Z]{3}$/.test(currency)) throw new Error('rate');
        if (!cancelled) {
          setHpayRate(rate);
          setHpayCurrency(currency);
          setHpayRateStatus('ok');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setHpayRate(null);
          setHpayCurrency(null);
          setHpayRateStatus('unavailable');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, session?.access_token]);

  useEffect(() => {
    if (!isOpen || !user) return;
    (async () => {
      const { data } = await supabase
        .from('addresses')
        .select('*')
        .eq('user_id', user.id)
        .order('is_default', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (data) {
        const a = data as Address;
        setShip({
          shipping_full_name: a.full_name || '',
          shipping_phone: a.phone || '',
          shipping_street: a.street || '',
          shipping_city: a.city || '',
          shipping_department: a.state_dept || '',
        });
      }
    })();
  }, [isOpen, user]);

  // Complete Stripe return (auth or guest token)
  useEffect(() => {
    if (!isOpen || !stripeReturn?.orderId) return;
    const token = stripeReturn.guestToken || guestToken || sessionStorage.getItem('klirline_guest_token');
    if (!session && !token) return;
    let cancelled = false;
    (async () => {
      setOrderId(stripeReturn.orderId);
      setPayMethod('stripe');
      setStep('processing');
      try {
        const headers: HeadersInit = {
          apikey: import.meta.env.VITE_SUPABASE_ANON_KEY as string,
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session?.access_token || import.meta.env.VITE_SUPABASE_ANON_KEY}`,
        };
        const res = await fetch(
          `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/stripe-checkout/verify`,
          {
            method: 'POST',
            headers,
            body: JSON.stringify({
              orderId: stripeReturn.orderId,
              sessionId: stripeReturn.sessionId,
              guestToken: token,
            }),
          },
        );
        const data = await res.json();
        if (cancelled) return;
        if (res.ok && data.success) {
          sessionStorage.removeItem('klirline_guest_token');
          await afterPaidSuccess(stripeReturn.orderId);
        } else {
          setErrorMsg(data.error || 'Paiement Stripe non confirmé.');
          setStep('error');
        }
      } catch (e) {
        if (!cancelled) {
          setErrorMsg(e instanceof Error ? e.message : 'Erreur vérification Stripe');
          setStep('error');
        }
      } finally {
        onStripeReturnHandled?.();
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, stripeReturn, session]);

  // Complete NatCash return (callback redirect)
  useEffect(() => {
    if (!isOpen || !natcashReturn?.orderId) return;
    const token = natcashReturn.guestToken || guestToken || sessionStorage.getItem('klirline_guest_token');
    if (!session && !token) return;
    let cancelled = false;
    (async () => {
      setOrderId(natcashReturn.orderId);
      setPayMethod('natcash');
      setStep('processing');
      try {
        const res = await fetch(
          `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/natcash-payment/verify`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${session?.access_token || import.meta.env.VITE_SUPABASE_ANON_KEY}`,
              apikey: import.meta.env.VITE_SUPABASE_ANON_KEY as string,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ orderId: natcashReturn.orderId, guestToken: token }),
          },
        );
        const data = await res.json();
        if (cancelled) return;
        if (res.ok && data.success) {
          sessionStorage.removeItem('klirline_guest_token');
          await afterPaidSuccess(natcashReturn.orderId);
        } else {
          setErrorMsg(data.error || 'Paiement NatCash non confirmé.');
          setStep('error');
        }
      } catch (e) {
        if (!cancelled) {
          setErrorMsg(e instanceof Error ? e.message : 'Erreur vérification NatCash');
          setStep('error');
        }
      } finally {
        onNatcashReturnHandled?.();
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, natcashReturn, session]);

  // HPay return URL. Success is shown only after /verify confirms via retrieve.
  useEffect(() => {
    if (!isOpen || !hpayReturn) return;
    if (!hpayReturn.orderId && !hpayReturn.sessionId) return;
    const token = hpayReturn.guestToken || guestToken || sessionStorage.getItem('klirline_guest_token');
    let cancelled = false;
    (async () => {
      if (hpayReturn.orderId) setOrderId(hpayReturn.orderId);
      if (hpayReturn.sessionId) setHpaySessionId(hpayReturn.sessionId);
      setPayMethod('hpay');
      setStep('processing');
      try {
        const res = await fetch(
          `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/hpay-payment/verify`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${session?.access_token || import.meta.env.VITE_SUPABASE_ANON_KEY}`,
              apikey: import.meta.env.VITE_SUPABASE_ANON_KEY as string,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              orderId: hpayReturn.orderId,
              sessionId: hpayReturn.sessionId,
              guestToken: token,
            }),
          },
        );
        const data = await res.json().catch(() => ({} as { success?: boolean; error?: string; orderId?: string }));
        if (cancelled) return;
        if (res.ok && data.success) {
          sessionStorage.removeItem('klirline_guest_token');
          sessionStorage.removeItem('klirline_pending_wallet');
          await afterPaidSuccess(data.orderId || hpayReturn.orderId || '');
        } else {
          setErrorMsg(data.error || 'Paiement HPay non confirmé.');
          setStep('error');
        }
      } catch (e) {
        if (!cancelled) {
          setErrorMsg(e instanceof Error ? e.message : 'Erreur vérification HPay');
          setStep('error');
        }
      } finally {
        onHpayReturnHandled?.();
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, hpayReturn, session]);

  // MonCash alert/return URL. Success is shown only after /verify confirms via Retrieve*.
  useEffect(() => {
    if (!isOpen || !moncashReturn) return;
    if (!moncashReturn.orderId && !moncashReturn.transactionId) return;
    const token = moncashReturn.guestToken || guestToken || sessionStorage.getItem('klirline_guest_token');
    let cancelled = false;
    (async () => {
      if (moncashReturn.orderId) setOrderId(moncashReturn.orderId);
      setMoncashTransactionId(moncashReturn.transactionId);
      setPayMethod('moncash');
      setStep('processing');
      try {
        const res = await fetch(
          `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/moncash-payment/verify`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${session?.access_token || import.meta.env.VITE_SUPABASE_ANON_KEY}`,
              apikey: import.meta.env.VITE_SUPABASE_ANON_KEY as string,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              orderId: moncashReturn.orderId,
              transactionId: moncashReturn.transactionId,
              guestToken: token,
            }),
          },
        );
        const data = await res.json().catch(() => ({} as { success?: boolean; error?: string; orderId?: string }));
        if (cancelled) return;
        if (res.ok && data.success) {
          sessionStorage.removeItem('klirline_guest_token');
          sessionStorage.removeItem('klirline_pending_wallet');
          if (typeof data.orderId === 'string') setOrderId(data.orderId);
          await afterPaidSuccess(data.orderId || moncashReturn.orderId || '');
        } else {
          setErrorMsg(data.error || 'Paiement MonCash non confirmé.');
          setStep('error');
        }
      } catch {
        if (!cancelled) {
          setErrorMsg('Paiement MonCash non confirmé.');
          setStep('error');
        }
      } finally {
        onMoncashReturnHandled?.();
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, moncashReturn, session]);

  // Resume wallet payment after same-window MonCash/NatCash redirect
  useEffect(() => {
    if (!isOpen || !walletResume?.orderId) return;
    setOrderId(walletResume.orderId);
    setPayMethod(walletResume.method);
    setGuestToken(sessionStorage.getItem('klirline_guest_token'));
    setStep('awaiting');
    onWalletResumeHandled?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, walletResume]);

  if (!isOpen) return null;

  const handleClose = () => {
    if (step === 'success') onSuccess();
    sessionStorage.removeItem('klirline_pending_wallet');
    setStep('summary');
    setErrorMsg('');
    setOrderId('');
    setCashOrder(null);
    onClose();
  };

  const setShipField = (k: keyof ShipForm, v: string) => setShip(s => ({ ...s, [k]: v }));

  const validateShip = (): string => {
    if (payMethod === 'hpay' && !hpaySelectable) {
      return 'HPay arrive bientôt. Choisissez la carte ou les espèces.';
    }
    if (!user) {
      const email = guestEmail.trim();
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return 'Email obligatoire pour payer sans compte.';
      }
    }
    if (!ship.shipping_full_name.trim()) return 'Nom du destinataire obligatoire.';
    if (!ship.shipping_phone.trim()) return 'Téléphone obligatoire.';
    if (delivery === 'pickup') return '';
    if (!ship.shipping_street.trim()) return 'Adresse (rue) obligatoire.';
    if (!ship.shipping_city.trim()) return 'Ville obligatoire.';
    if (!ship.shipping_department) return 'Département obligatoire.';
    return '';
  };

  const payHeaders = (): HeadersInit => ({
    Authorization: `Bearer ${session?.access_token || import.meta.env.VITE_SUPABASE_ANON_KEY}`,
    apikey: import.meta.env.VITE_SUPABASE_ANON_KEY as string,
    'Content-Type': 'application/json',
  });

  const afterPaidSuccess = async (paidOrderId: string) => {
    try {
      const sellerIds = [
        ...new Set(
          cartItems
            .map(i => i.product.seller_id)
            .filter((id): id is string => Boolean(id)),
        ),
      ];
      if (sellerIds.length) {
        const { data: apps } = await supabase
          .from('vendor_applications')
          .select('business_phone, user_id')
          .eq('status', 'approved')
          .in('user_id', sellerIds)
          .limit(1);
        const phone = apps?.[0]?.business_phone;
        setWaSellerUrl(
          orderPaidWhatsAppUrl({
            sellerPhone: phone,
            orderId: paidOrderId,
            city: ship.shipping_city,
            locale,
          }),
        );
      }
    } catch { /* ignore */ }
    setStep('success');
  };

  const createPendingOrder = async (): Promise<{ orderId: string; guestToken: string | null; total: number }> => {
    const res = await fetch(
      `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/checkout-create`,
      {
        method: 'POST',
        headers: payHeaders(),
        body: JSON.stringify({
          items: cartItems.map(item => ({
            product_id: item.product_id,
            quantity: item.quantity,
          })),
          payment_method: payMethod,
          delivery_method: delivery,
          guest_email: user ? undefined : guestEmail.trim().toLowerCase(),
          shipping_full_name: ship.shipping_full_name.trim(),
          shipping_phone: ship.shipping_phone.trim(),
          shipping_street: delivery === 'pickup' ? '' : ship.shipping_street.trim(),
          shipping_city: delivery === 'pickup' ? '' : ship.shipping_city.trim(),
          shipping_department: delivery === 'pickup' ? '' : ship.shipping_department,
        }),
      },
    );
    const data = await res.json();
    if (!res.ok || !data.orderId) {
      throw new Error(data.error || 'Impossible de créer la commande.');
    }
    const token = (data.guestToken as string | null) ?? null;
    if (token) {
      setGuestToken(token);
      sessionStorage.setItem('klirline_guest_token', token);
    }
    return {
      orderId: data.orderId as string,
      guestToken: token,
      total: Number(data.total),
    };
  };

  const initiatePayment = async () => {
    const shipErr = validateShip();
    if (shipErr) {
      setErrorMsg(shipErr);
      return;
    }

    setStep('processing');
    setErrorMsg('');

    try {
      const { orderId: newOrderId, guestToken: token, total: serverTotal } = await createPendingOrder();
      setOrderId(newOrderId);

      if (payMethod === 'cash') {
        // Aucun encaissement en ligne : le vendeur confirme la réception des espèces.
        setCashOrder({ total: Number.isFinite(serverTotal) ? serverTotal : grandTotal, delivery });
        setStep('success');
        return;
      }

      if (payMethod === 'stripe') {
        const origin = window.location.origin;
        // guest_token stays in sessionStorage only — never in the return URL
        const res = await fetch(
          `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/stripe-checkout/create`,
          {
            method: 'POST',
            headers: payHeaders(),
            body: JSON.stringify({
              orderId: newOrderId,
              guestToken: token,
              successUrl: `${origin}/?checkout=stripe_success&order_id=${newOrderId}&session_id={CHECKOUT_SESSION_ID}`,
              cancelUrl: `${origin}/?checkout=stripe_cancel&order_id=${newOrderId}`,
            }),
          },
        );
        const payData = await res.json();
        if (!res.ok || payData.error || !payData.checkoutUrl) {
          throw new Error(payData.error || 'Échec d’initialisation Stripe.');
        }
        window.location.href = payData.checkoutUrl as string;
        return;
      }

      const fn = payMethod === 'natcash'
        ? 'natcash-payment/create'
        : payMethod === 'hpay'
          ? 'hpay-payment/create'
          : 'moncash-payment/create';
      const label = payMethod === 'natcash' ? 'NatCash' : payMethod === 'hpay' ? 'HPay' : 'MonCash';

      const res = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/${fn}`,
        {
          method: 'POST',
          headers: payHeaders(),
          body: JSON.stringify({ orderId: newOrderId, guestToken: token }),
        },
      );

      const payData = await res.json();
      if (!res.ok || payData.error) {
        throw new Error(payData.error || `Échec d’initialisation ${label}.`);
      }

      if ((payMethod === 'moncash' || payMethod === 'hpay') && payData.alreadySettled) {
        await confirmPayment(newOrderId);
        return;
      }

      if (payMethod === 'hpay' && typeof payData.sessionId === 'string') {
        setHpaySessionId(payData.sessionId);
      }

      const { paymentUrl } = payData;
      if (!paymentUrl) {
        throw new Error(`Échec d’initialisation ${label}.`);
      }
      // Same-window redirect (Capacitor-safe). Token already in sessionStorage.
      sessionStorage.setItem(
        'klirline_pending_wallet',
        JSON.stringify({ orderId: newOrderId, method: payMethod }),
      );
      if (payMethod === 'hpay' && PAYMENTS.hpayEmbed && typeof payData.sessionId === 'string') {
        setStep('awaiting');
        try {
          await mountHpayEmbed(payData.sessionId as string);
          return;
        } catch {
          // Fall back to the hosted payment page.
        }
      }
      window.location.href = paymentUrl as string;
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur inattendue.');
      setStep('error');
    }
  };

  const confirmPayment = async (explicitOrderId?: string) => {
    setStep('processing');
    try {
      const fn = payMethod === 'natcash'
        ? 'natcash-payment/verify'
        : payMethod === 'hpay'
          ? 'hpay-payment/verify'
          : 'moncash-payment/verify';
      const label = payMethod === 'natcash' ? 'NatCash' : payMethod === 'hpay' ? 'HPay' : 'MonCash';
      const token = guestToken || sessionStorage.getItem('klirline_guest_token');
      const id = explicitOrderId || orderId;

      const res = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/${fn}`,
        {
          method: 'POST',
          headers: payHeaders(),
          body: JSON.stringify({
            orderId: id,
            guestToken: token,
            transactionId: payMethod === 'moncash' ? moncashTransactionId : undefined,
            sessionId: payMethod === 'hpay' ? hpaySessionId : undefined,
          }),
        },
      );

      const verifyData = await res.json().catch(() => ({} as { success?: boolean; error?: string }));
      if (res.ok && verifyData.success) {
        sessionStorage.removeItem('klirline_guest_token');
        sessionStorage.removeItem('klirline_pending_wallet');
        await afterPaidSuccess(id);
        return;
      }

      throw new Error(
        verifyData.error ||
          `Paiement non confirmé. Terminez sur ${label}, puis réessayez.`,
      );
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Échec de vérification.');
      setStep('error');
    }
  };

  const walletLabel = payMethod === 'natcash' ? 'NatCash' : payMethod === 'hpay' ? 'HPay' : 'MonCash';
  const isWallet = payMethod === 'hpay' || payMethod === 'moncash' || payMethod === 'natcash';

  return (
    <>
      <div className="fixed inset-0 bg-black/60 z-50 backdrop-blur-sm" onClick={step === 'summary' ? handleClose : undefined} />
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-none">
        <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden pointer-events-auto max-h-[92vh] overflow-y-auto">

          <div className="bg-brand-dark text-white px-6 py-5 flex items-center justify-between sticky top-0">
            <div className="flex items-center gap-3">
              <ShoppingBag className="w-6 h-6 text-accent" />
              <h2 className="text-xl font-bold">Paiement</h2>
            </div>
            {step !== 'processing' && (
              <button onClick={handleClose} className="text-slate-400 hover:text-accent transition-colors">
                <X className="w-5 h-5" />
              </button>
            )}
          </div>

          {step === 'summary' && (
            <div className="p-6">
              {errorMsg && (
                <div className="flex gap-2 bg-red-50 border border-red-200 text-red-700 rounded-lg px-3 py-2 text-sm mb-4">
                  <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
                  {errorMsg}
                </div>
              )}

              <h3 className="text-sm font-semibold text-slate-500 uppercase tracking-wide mb-3">Résumé</h3>
              <div className="space-y-3 mb-5 max-h-40 overflow-y-auto">
                {cartItems.map(item => {
                  const unit = getDisplayPrice(item.product);
                  return (
                    <div key={item.id} className="flex items-center gap-3">
                      <img src={item.product.image_url} alt={item.product.name} className="w-12 h-12 rounded-lg object-cover flex-shrink-0" />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-slate-800 truncate">{item.product.name}</p>
                        <p className="text-xs text-gray-500">Qté : {item.quantity}</p>
                      </div>
                      <p className="text-sm font-semibold text-slate-800">
                        {formatHtg(unit * item.quantity)}
                      </p>
                    </div>
                  );
                })}
              </div>

              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Mode de livraison</p>
              <div className="grid grid-cols-2 gap-2 mb-3" role="radiogroup" aria-label="Mode de livraison">
                {([
                  ['pickup', 'Retrait en boutique', 'Gratuit', Store],
                  ['shipping', 'Livraison', 'Selon le département', Truck],
                ] as const).map(([id, label, hint, Icon]) => {
                  const disabled = id === 'pickup' && !pickupAllowed;
                  const active = delivery === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      disabled={disabled}
                      onClick={() => setDelivery(id)}
                      className={`flex flex-col items-start gap-1 p-3 rounded-xl border-2 text-left transition-colors ${
                        disabled
                          ? 'border-gray-100 bg-gray-50 opacity-60 cursor-not-allowed'
                          : active
                            ? 'border-brand bg-brand-50'
                            : 'border-gray-200 hover:border-gray-300'
                      }`}
                    >
                      <Icon className={`w-5 h-5 ${active ? 'text-brand' : 'text-slate-500'}`} />
                      <span className="text-sm font-bold text-slate-800">{label}</span>
                      <span className="text-[11px] text-gray-500">{hint}</span>
                    </button>
                  );
                })}
              </div>
              {!pickupAllowed && (
                <p className="text-[11px] text-gray-500 -mt-1 mb-3">
                  Retrait en boutique possible quand le panier vient d’une seule boutique.
                </p>
              )}

              {delivery === 'pickup' && (
                <div className="bg-brand-50 border border-brand/20 rounded-xl p-3 mb-3 text-sm text-slate-700 flex gap-2">
                  <Store className="w-4 h-4 text-brand flex-shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold text-slate-800">Retrait chez le vendeur</p>
                    {pickupShops && pickupShops.length > 0 ? (
                      pickupShops.map(shop => (
                        <p key={shop.seller_id} className="text-xs text-slate-600 mt-0.5">
                          <span className="font-medium">{shop.business_name || 'Boutique'}</span>
                          {[shop.pickup_address, shop.city, shop.department].filter(Boolean).length > 0
                            ? ` · ${[shop.pickup_address, shop.city, shop.department].filter(Boolean).join(', ')}`
                            : ''}
                          {shop.pickup_instructions ? (
                            <span className="block text-[11px] text-slate-500">{shop.pickup_instructions}</span>
                          ) : null}
                          {!shop.pickup_address ? (
                            <span className="block text-[11px] text-slate-500">
                              Le vendeur vous contactera pour convenir du lieu et de l’heure de retrait.
                            </span>
                          ) : null}
                        </p>
                      ))
                    ) : (
                      <p className="text-xs text-slate-600 mt-0.5">
                        Le vendeur vous contactera pour convenir du lieu et de l’heure de retrait.
                      </p>
                    )}
                    <p className="text-[11px] text-gray-500 mt-1">Aucun frais de livraison.</p>
                  </div>
                </div>
              )}

              <div className="border border-gray-200 rounded-xl p-4 mb-5 space-y-3">
                <div className="flex items-center gap-2 mb-1">
                  <MapPin className="w-4 h-4 text-brand" />
                  <p className="text-sm font-semibold text-slate-800">
                    {delivery === 'pickup' ? 'Vos coordonnées' : 'Adresse de livraison'}
                  </p>
                </div>
                {!user && (
                  <div>
                    <label className="text-xs text-gray-500 block mb-1">Email (reçu de commande)</label>
                    <input
                      type="email"
                      value={guestEmail}
                      onChange={e => setGuestEmail(e.target.value)}
                      placeholder="vous@email.com"
                      className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand"
                    />
                    <p className="text-[11px] text-gray-400 mt-1">Paiement sans compte — un email suffit.</p>
                  </div>
                )}
                {(
                  (delivery === 'pickup'
                    ? [
                      ['shipping_full_name', 'Nom complet', 'text'],
                      ['shipping_phone', 'Téléphone +509', 'tel'],
                    ]
                    : [
                      ['shipping_full_name', 'Nom complet', 'text'],
                      ['shipping_phone', 'Téléphone +509', 'tel'],
                      ['shipping_street', 'Rue / adresse', 'text'],
                      ['shipping_city', 'Ville', 'text'],
                    ]) as [keyof ShipForm, string, string][]
                ).map(([key, label, type]) => (
                  <div key={key}>
                    <label className="block text-xs font-medium text-gray-600 mb-1">{label} *</label>
                    <input
                      type={type}
                      value={ship[key]}
                      onChange={e => setShipField(key, e.target.value)}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand"
                    />
                  </div>
                ))}
                {delivery === 'shipping' && (
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Département *</label>
                  <select
                    value={ship.shipping_department}
                    onChange={e => setShipField('shipping_department', e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-brand"
                  >
                    <option value="">Choisir…</option>
                    {HAITI_DEPARTMENTS.map(d => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                </div>
                )}
              </div>

              <div className="border-t border-gray-200 pt-4 mb-4 space-y-1.5">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-slate-600">{t('subtotal')}</span>
                  <span className="font-medium">{formatHtg(cartTotal)}</span>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-slate-600">{t('shippingFee')}</span>
                  <span className="font-medium">
                    {delivery === 'pickup' ? 'Gratuit (retrait)' : formatHtg(shippingFee)}
                  </span>
                </div>
                {delivery === 'shipping' && (
                  <p className="text-[11px] text-gray-500">{t('zoneHint')}</p>
                )}
                <div className="flex items-center justify-between pt-1">
                  <span className="text-base font-semibold text-slate-700">{t('total')}</span>
                  <span className="text-2xl font-bold text-slate-900">{formatHtg(grandTotal)}</span>
                </div>
                <p className="text-[11px] text-gray-500 mt-2">
                  {payMethod === 'cash'
                    ? 'Espèces remises directement au vendeur, qui confirme la réception sur KlirMarket.'
                    : `Séquestre KlirMarket (commission ${Math.round(KLIRLINE_COMMISSION_RATE * 100)} %) jusqu’à confirmation de livraison.`}
                </p>
              </div>

              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Mode de paiement</p>
              <div className="space-y-2 mb-5">
                {PAYMENTS.hpay && (
                <button
                  type="button"
                  onClick={() => hpaySelectable && pickPayMethod('hpay')}
                  disabled={!hpaySelectable}
                  aria-disabled={!hpaySelectable}
                  data-testid="pay-hpay"
                  className={`w-full flex items-center gap-3 p-3.5 rounded-xl border-2 text-left transition-colors ${
                    !hpaySelectable
                      ? 'border-gray-200 bg-gray-50 opacity-70 cursor-not-allowed'
                      : payMethod === 'hpay'
                        ? 'border-orange-600 bg-orange-50'
                        : 'border-gray-200 hover:border-gray-300'
                  }`}
                >
                  <div className={`w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 ${hpaySelectable ? 'bg-orange-600' : 'bg-gray-400'}`}>
                    <CreditCard className="w-5 h-5 text-white" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-bold text-slate-800 flex items-center gap-2">
                      HPay
                      {hpayRateStatus === 'soon' && (
                        <span className="text-[10px] font-semibold uppercase tracking-wide bg-gray-200 text-gray-600 rounded-full px-2 py-0.5">
                          Bientôt
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-gray-500">
                      {hpayRateStatus === 'soon'
                        ? 'Bientôt disponible sur KlirMarket'
                        : hpayChargeDisplay.ok
                          ? `Carte HPay · ≈ ${hpayChargeDisplay.amount} ${hpayCurrency}`
                          : hpayRateStatus === 'unavailable'
                            ? 'Carte HPay · indisponible pour le moment'
                            : 'Carte HPay · vérification…'}
                    </p>
                  </div>
                  <span className={`w-4 h-4 rounded-full border-2 ${payMethod === 'hpay' && hpaySelectable ? 'border-orange-600 bg-orange-600' : 'border-gray-300'}`} />
                </button>
                )}

                <button
                  type="button"
                  onClick={() => pickPayMethod('stripe')}
                  className={`w-full flex items-center gap-3 p-3.5 rounded-xl border-2 text-left transition-colors ${
                    payMethod === 'stripe'
                      ? 'border-brand bg-brand-50'
                      : 'border-gray-200 hover:border-gray-300'
                  }`}
                >
                  <div className="w-10 h-10 bg-brand rounded-full flex items-center justify-center flex-shrink-0">
                    <CreditCard className="w-5 h-5 text-white" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-bold text-slate-800">Carte · Stripe</p>
                    <p className="text-xs text-gray-500">≈ ${usdEstimate} USD · paiement sécurisé Stripe</p>
                    <div className="flex flex-wrap gap-1 mt-1.5" aria-label="Moyens acceptés par Stripe">
                      {STRIPE_LOGOS.map(logo => (
                        <img
                          key={logo.alt}
                          src={logo.src}
                          alt={logo.alt}
                          title={logo.alt}
                          width={38}
                          height={24}
                          loading="lazy"
                          className="h-6 w-[38px]"
                        />
                      ))}
                    </div>
                  </div>
                  <span className={`w-4 h-4 rounded-full border-2 flex-shrink-0 ${payMethod === 'stripe' ? 'border-brand bg-brand' : 'border-gray-300'}`} />
                </button>

                {PAYMENTS.cash && (
                <button
                  type="button"
                  disabled={!cashAllowed}
                  onClick={() => cashAllowed && pickPayMethod('cash')}
                  className={`w-full flex items-center gap-3 p-3.5 rounded-xl border-2 text-left transition-colors ${
                    !cashAllowed
                      ? 'border-gray-100 bg-gray-50 opacity-60 cursor-not-allowed'
                      : payMethod === 'cash'
                        ? 'border-emerald-600 bg-emerald-50'
                        : 'border-gray-200 hover:border-gray-300'
                  }`}
                >
                  <div className="w-10 h-10 bg-emerald-600 rounded-full flex items-center justify-center flex-shrink-0">
                    <Banknote className="w-5 h-5 text-white" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-bold text-slate-800">Cash · espèces</p>
                    <p className="text-xs text-gray-500">
                      {!cashAllowed
                        ? 'Possible quand le panier vient d’une seule boutique'
                        : delivery === 'pickup'
                          ? 'Payez en gourdes au retrait en boutique'
                          : 'Payez en gourdes à la livraison'}
                    </p>
                  </div>
                  <span className={`w-4 h-4 rounded-full border-2 ${payMethod === 'cash' ? 'border-emerald-600 bg-emerald-600' : 'border-gray-300'}`} />
                </button>
                )}
              </div>

              <button
                onClick={initiatePayment}
                className={`w-full text-white py-3.5 rounded-xl font-bold flex items-center justify-center gap-2 transition-colors shadow-lg ${
                  payMethod === 'stripe'
                    ? 'bg-brand hover:bg-brand-mid'
                    : payMethod === 'cash'
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : payMethod === 'hpay'
                        ? 'bg-orange-600 hover:bg-orange-700'
                        : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                {payMethod === 'cash'
                  ? <Banknote className="w-5 h-5" />
                  : payMethod === 'stripe' || payMethod === 'hpay' ? <CreditCard className="w-5 h-5" /> : <Smartphone className="w-5 h-5" />}
                {payMethod === 'cash'
                  ? `Commander · ${formatHtg(grandTotal)} en espèces`
                  : payMethod === 'stripe'
                  ? `Payer par carte · ~$${usdEstimate}`
                  : payMethod === 'hpay'
                    ? (hpayChargeDisplay.ok
                      ? `Payer ${formatHtg(grandTotal)} · ≈ ${hpayChargeDisplay.amount} ${hpayCurrency}`
                      : `Payer ${formatHtg(grandTotal)}`)
                    : `Payer ${formatHtg(grandTotal)}`}
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}

          {step === 'processing' && (
            <div className="p-12 flex flex-col items-center text-center">
              <div className="w-16 h-16 border-4 border-accent border-t-transparent rounded-full animate-spin mb-4" />
              <p className="text-lg font-semibold text-slate-800">Traitement…</p>
            </div>
          )}

          {step === 'awaiting' && (
            <div className="p-6 text-center">
              <div className={`w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4 ${
                payMethod === 'natcash' ? 'bg-amber-100' : payMethod === 'hpay' ? 'bg-orange-100' : 'bg-red-100'
              }`}>
                <ExternalLink className={`w-8 h-8 ${payMethod === 'natcash' ? 'text-amber-600' : payMethod === 'hpay' ? 'text-orange-600' : 'text-red-600'}`} />
              </div>
              <h3 className="text-lg font-bold text-slate-800 mb-2">Terminez sur {walletLabel}</h3>
              <p className="text-sm text-gray-600 mb-6">
                Payez <span className="font-bold">{formatHtg(grandTotal)}</span> puis cliquez ci-dessous.
              </p>
              <button
                onClick={() => { void confirmPayment(); }}
                className="w-full bg-green-600 hover:bg-green-700 text-white py-3 rounded-xl font-bold transition-colors shadow-md mb-3"
              >
                J’ai terminé le paiement
              </button>
              <button onClick={handleClose} className="w-full text-sm text-gray-500 py-2">Fermer</button>
            </div>
          )}

          {step === 'success' && (
            <div className="p-8 flex flex-col items-center text-center">
              <div className="w-20 h-20 bg-green-100 rounded-full flex items-center justify-center mb-4">
                <CheckCircle className="w-10 h-10 text-green-600" />
              </div>
              <h3 className="text-2xl font-bold text-slate-800 mb-2">
                {cashOrder ? 'Commande enregistrée' : 'Paiement réussi'}
              </h3>
              <p className="text-gray-600 text-sm mb-2">
                {cashOrder
                  ? `Payez ${formatHtg(cashOrder.total)} en espèces ${
                    cashOrder.delivery === 'pickup' ? 'au retrait en boutique' : 'à la livraison'
                  }. Rien n’a été débité en ligne : le vendeur confirme la réception des espèces.`
                  : 'Fonds en séquestre. Le vendeur sera payé après confirmation de livraison (+ photo).'}
              </p>
              {orderId && (
                <p className="text-xs text-gray-400 font-mono mb-6">Commande : {orderId.slice(0, 8).toUpperCase()}</p>
              )}
              <button
                onClick={handleClose}
                className="w-full bg-brand hover:bg-brand-mid text-white py-3 rounded-xl font-bold transition-colors"
              >
                Continuer
              </button>
              {waSellerUrl && (
                <a
                  href={waSellerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-3 w-full inline-flex items-center justify-center gap-2 bg-[#25D366] hover:bg-[#1ebe57] text-white py-3 rounded-xl font-bold transition-colors"
                >
                  {t('whatsappOrder')}
                </a>
              )}
            </div>
          )}

          {step === 'error' && (
            <div className="p-8 flex flex-col items-center text-center">
              <div className="w-20 h-20 bg-red-100 rounded-full flex items-center justify-center mb-4">
                <AlertCircle className="w-10 h-10 text-red-500" />
              </div>
              <h3 className="text-xl font-bold text-slate-800 mb-2">Échec</h3>
              <p className="text-sm text-gray-600 mb-6">{errorMsg}</p>
              <button
                onClick={() => { setErrorMsg(''); setStep(orderId && isWallet ? 'awaiting' : 'summary'); }}
                className="w-full bg-brand hover:bg-brand-mid text-white py-3 rounded-xl font-bold mb-3"
              >
                Réessayer
              </button>
              <button onClick={handleClose} className="w-full text-sm text-gray-500 py-2">Annuler</button>
            </div>
          )}
        </div>
      </div>
    </>
  );
};
