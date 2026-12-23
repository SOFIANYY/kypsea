import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { api, type Checkout } from "../lib/api.ts";
import { errorMessage } from "../lib/errors.ts";
import { formatPrice } from "../lib/format.ts";

type StripeElements = {
  create: (
    type: "payment",
    options?: { wallets?: { applePay?: "auto" | "never"; googlePay?: "auto" | "never" } },
  ) => { mount: (node: HTMLElement) => void; unmount: () => void };
};

type StripeClient = {
  elements: (options: { clientSecret: string; appearance?: { variables: Record<string, string> } }) => StripeElements;
  confirmPayment: (options: {
    elements: StripeElements;
    redirect: "always";
    confirmParams: { return_url: string };
  }) => Promise<{ error?: { message?: string }; paymentIntent?: { id: string } }>;
};

type StripeFactory = (key: string, options: { stripeAccount: string }) => StripeClient;

function loadStripeJs() {
  const current = (window as Window & { Stripe?: StripeFactory }).Stripe;
  if (current) return Promise.resolve(current);
  return new Promise<StripeFactory>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://js.stripe.com/v3/";
    script.onload = () => {
      const factory = (window as Window & { Stripe?: StripeFactory }).Stripe;
      if (factory) resolve(factory);
      else reject(new Error("PAYMENT_UNAVAILABLE"));
    };
    script.onerror = () => reject(new Error("PAYMENT_UNAVAILABLE"));
    document.head.appendChild(script);
  });
}

type Props = {
  token: string;
  rentalId: number;
  conversationId?: number;
  title: string;
  onClose: () => void;
  onPaid: () => void;
};

export function CheckoutDialog({ token, rentalId, conversationId, title, onClose, onPaid }: Props) {
  const { t } = useTranslation();
  const [checkout, setCheckout] = useState<Checkout | null>(null);
  const [error, setError] = useState<string | null>(null);
  const onPaidRef = useRef(onPaid);
  onPaidRef.current = onPaid;

  useEffect(() => {
    let cancelled = false;
    setCheckout(null);
    setError(null);
    api.rentalCheckout(token, rentalId)
      .then((result) => {
        if (cancelled) return;
        if (result.alreadyPaid) {
          onPaidRef.current();
          return;
        }
        setCheckout(result);
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err, t));
      });
    return () => {
      cancelled = true;
    };
  }, [token, rentalId, t]);

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className="dialog checkout-dialog" role="dialog" aria-modal="true" aria-label={t("checkout.title")} onClick={(event) => event.stopPropagation()}>
        <h2>{t("checkout.title")}</h2>
        <p className="muted">{title}</p>
        {error ? <p className="error">{error}</p> : null}
        {!checkout && !error ? <p className="muted">{t("checkout.loading")}</p> : null}
        {checkout ? (
          <PayForm
            checkout={checkout}
            token={token}
            rentalId={rentalId}
            conversationId={conversationId}
            onPaid={onPaid}
          />
        ) : null}
        <button type="button" className="btn ghost" onClick={onClose}>
          {t("dates.cancel")}
        </button>
      </div>
    </div>
  );
}

function returnUrl(rentalId: number, conversationId?: number) {
  const params = new URLSearchParams({ rental: String(rentalId) });
  if (conversationId) params.set("conversation", String(conversationId));
  return `${window.location.origin}/pay/return?${params}`;
}

function PayForm({
  checkout,
  token,
  rentalId,
  conversationId,
  onPaid,
}: {
  checkout: Checkout;
  token: string;
  rentalId: number;
  conversationId?: number;
  onPaid: () => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const mountRef = useRef<HTMLDivElement>(null);
  const stripeRef = useRef<{ stripe: StripeClient; elements: StripeElements } | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [paidIntentId, setPaidIntentId] = useState<string | null>(null);

  useEffect(() => {
    let element: { mount: (node: HTMLElement) => void; unmount: () => void } | null = null;
    let cancelled = false;
    loadStripeJs()
      .then((factory) => {
        if (cancelled || !mountRef.current) return;
        const stripe = factory(checkout.publishableKey, { stripeAccount: checkout.stripeAccountId });
        const elements = stripe.elements({
          clientSecret: checkout.clientSecret,
          appearance: { variables: { colorPrimary: "#0f3d2e", borderRadius: "10px" } },
        });
        element = elements.create("payment", {
          wallets: { applePay: "auto", googlePay: "auto" },
        });
        element.mount(mountRef.current);
        stripeRef.current = { stripe, elements };
        setReady(true);
      })
      .catch(() => {
        if (!cancelled) setError(t("errors.PAYMENT_UNAVAILABLE"));
      });
    return () => {
      cancelled = true;
      element?.unmount();
      stripeRef.current = null;
    };
  }, [checkout.clientSecret, checkout.publishableKey, checkout.stripeAccountId, t]);

  async function finish(paymentIntentId: string) {
    const result = await api.payRental(token, rentalId, paymentIntentId);
    onPaid();
    const params = new URLSearchParams({ rental: String(rentalId), payment_intent: paymentIntentId });
    if (conversationId) params.set("conversation", String(conversationId));
    navigate(`/pay/return?${params}`, { replace: true, state: { rental: result.rental } });
  }

  async function pay() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (paidIntentId) {
        await finish(paidIntentId);
        return;
      }
      const current = stripeRef.current;
      if (!current) return;
      const result = await current.stripe.confirmPayment({
        elements: current.elements,
        redirect: "always",
        confirmParams: { return_url: returnUrl(rentalId, conversationId) },
      });
      if (result.error) {
        setError(result.error.message || t("errors.PAYMENT_INVALID"));
        return;
      }
      const paymentIntentId = result.paymentIntent?.id;
      if (!paymentIntentId) {
        setError(t("errors.PAYMENT_INVALID"));
        return;
      }
      setPaidIntentId(paymentIntentId);
      await finish(paymentIntentId);
    } catch (err) {
      setError(errorMessage(err, t));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="checkout-lines">
        <div>
          <span>{t("checkout.place")}</span>
          <span>{formatPrice(checkout.ownerAmount, checkout.currency)}</span>
        </div>
        <div>
          <span>{t("checkout.fee")}</span>
          <span>{formatPrice(checkout.feeAmount, checkout.currency)}</span>
        </div>
        <div className="total">
          <span>{t("checkout.total")}</span>
          <span>{formatPrice(checkout.total, checkout.currency)}</span>
        </div>
      </div>
      <p className="field-hint">{t("checkout.hold")}</p>
      <div ref={mountRef} />
      <p className="field-hint">{t("checkout.cardHint")}</p>
      {error ? <p className="error">{error}</p> : null}
      <button type="button" className="btn primary" disabled={busy || !ready} onClick={() => void pay()}>
        {t("checkout.pay", { price: formatPrice(checkout.total, checkout.currency) })}
      </button>
    </>
  );
}
