/** Rewrite absolute API upload URLs to same-origin paths (Vite proxies `/uploads`). */
export function mediaUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url, window.location.origin);
    if (parsed.pathname.startsWith("/uploads/")) {
      return `${parsed.pathname}${parsed.search}`;
    }
    if (/^\/conversations\/\d+\/files\/\d+$/.test(parsed.pathname)) {
      return `/api${parsed.pathname}`;
    }
  } catch {
    /* keep original */
  }
  return url;
}
