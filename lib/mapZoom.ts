/** Rough Leaflet zoom 9 ≈ this latitudeDelta. */
export const PRICE_DELTA_MAX = 1.4;

export function showPricesForDelta(latitudeDelta: number) {
  return latitudeDelta <= PRICE_DELTA_MAX;
}
