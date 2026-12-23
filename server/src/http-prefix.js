/** The web app calls /api/... on the public site. Mobile does the same in a release build. */
export function stripApiPrefix(url) {
  const value = String(url || "");
  if (value === "/api") return "/";
  if (value.startsWith("/api/")) return value.slice(4);
  if (value.startsWith("/api?")) return `/${value.slice(4)}`;
  return value;
}

export function websocketPath(url) {
  const path = String(url || "").split("?")[0];
  return path === "/ws" || path === "/api/ws";
}
