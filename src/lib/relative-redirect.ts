/**
 * Redirect from a route handler with a RELATIVE Location header.
 *
 * Behind the edge proxy a route handler's `request.url` carries the app's
 * internal origin (e.g. `https://0.0.0.0:3000`), so an absolute redirect built
 * from it sends the browser to an address it cannot reach. A relative
 * Location resolves against the address the browser actually used.
 */
export function relativeRedirect(location: string, status: 302 | 303 | 307 = 303): Response {
  if (!location.startsWith("/") || location.startsWith("//")) {
    throw new Error("relativeRedirect needs a same-site path starting with '/'.");
  }
  return new Response(null, { status, headers: { Location: location } });
}
