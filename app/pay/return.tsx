import { Redirect } from "expo-router";

/** Stripe comes back here. The API, not this URL, decides that a rental is paid. */
export default function PayReturn() {
  return <Redirect href="/(tabs)/bookings" />;
}
