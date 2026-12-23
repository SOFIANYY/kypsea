import Constants from "expo-constants";
import * as Linking from "expo-linking";
import { initPaymentSheet, initStripe, presentPaymentSheet } from "@stripe/stripe-react-native";
import { ApiError, api, type Rental } from "./api";

export const APPLE_MERCHANT_ID = "merchant.app.kypsea";

function paymentIntentIdFromSecret(clientSecret: string) {
  const id = clientSecret.split("_secret_")[0];
  if (!id?.startsWith("pi_")) throw new ApiError("PAYMENT_INVALID");
  return id;
}

function urlScheme() {
  return Constants.appOwnership === "expo" ? Linking.createURL("/--/") : Linking.createURL("");
}

export type PayResult =
  | { status: "paid"; rental: Rental }
  | { status: "alreadyPaid" }
  | { status: "cancelled" };

/** In-app Stripe Payment Sheet (card + Apple Pay / Google Pay when available). */
export async function payRentalInApp(token: string, rentalId: number): Promise<PayResult> {
  const checkout = await api.rentalCheckout(token, rentalId);
  if (checkout.alreadyPaid) return { status: "alreadyPaid" };
  if (!checkout.clientSecret || !checkout.publishableKey || !checkout.stripeAccountId) {
    throw new ApiError("PAYMENT_UNAVAILABLE");
  }

  await initStripe({
    publishableKey: checkout.publishableKey,
    stripeAccountId: checkout.stripeAccountId,
    merchantIdentifier: APPLE_MERCHANT_ID,
    urlScheme: urlScheme(),
  });

  const { error: initError } = await initPaymentSheet({
    merchantDisplayName: "Kypsea",
    paymentIntentClientSecret: checkout.clientSecret,
    returnURL: Linking.createURL("pay/return"),
    applePay: { merchantCountryCode: "FR" },
    googlePay: {
      merchantCountryCode: "FR",
      currencyCode: checkout.currency.toUpperCase(),
      testEnv: checkout.publishableKey.startsWith("pk_test"),
    },
    appearance: {
      colors: { primary: "#0F3D2E" },
    },
  });
  if (initError) throw new ApiError("PAYMENT_UNAVAILABLE", initError.message);

  const { error: presentError } = await presentPaymentSheet();
  if (presentError) {
    if (presentError.code === "Canceled") return { status: "cancelled" };
    throw new ApiError("PAYMENT_INVALID", presentError.message);
  }

  const paymentIntentId = paymentIntentIdFromSecret(checkout.clientSecret);
  const result = await api.payRental(token, rentalId, paymentIntentId);
  return { status: "paid", rental: result.rental };
}
