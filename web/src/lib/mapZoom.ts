/** Below this Leaflet zoom, hide price pins. */
export const PRICE_ZOOM_MIN = 9;

export function showPricesAtZoom(zoom: number) {
  return zoom >= PRICE_ZOOM_MIN;
}
