import { NextResponse } from "next/server"
import type { NextRequest } from "next/server"

import {
  parseSessionTokenEdge,
  SESSION_COOKIE_NAME,
} from "@/src/modules/auth/lib/session"
import { legacyHelpDeskTarget } from "@/src/modules/communication/unified/lib/unified-rules"
import { legacyInboxTarget } from "@/src/modules/notifications/lib/notifications-page"

// The integration API authenticates each call with its own API key, not a session.
// Restore progress is keyed by the run's random id: a restore ends every session.
const PUBLIC_PATHS = ["/login", "/privacy", "/api/health", "/brand-logo", "/login-backdrop", "/api/integrations", "/api/restore-progress", "/manifest.webmanifest", "/phone-alerts-sw.js"]
const PASSWORD_CHANGE_PATH = "/account/change-password"

function matchesPath(pathname: string, paths: string[]) {
  return paths.some(
    (path) =>
      pathname === path || pathname.startsWith(`${path}/`),
  )
}

function isApiPath(pathname: string) {
  return pathname === "/api" || pathname.startsWith("/api/")
}

/** Server Actions POST to the current URL. Redirecting them yields HTML, not an action result. */
function isServerAction(request: NextRequest) {
  return request.headers.has("next-action")
}

/**
 * `fetch` follows redirects, so sending an API caller to `/login` resolves as a
 * 200 HTML page that reads as corrupt JSON. Answer with a status instead.
 */
function apiAuthFailure(status: 401 | 403) {
  return NextResponse.json(
    { error: status === 401 ? "unauthenticated" : "password_change_required" },
    { status },
  )
}

function actionPasswordChangeRequired() {
  return NextResponse.json(
    { error: "password_change_required" },
    { status: 403 },
  )
}

/**
 * Server-action gate (defense in depth — actions still call requireActor /
 * assertSession; vitest audit enforces helpers).
 *
 * Unauthenticated actions always pass: login has no session, and logout must
 * still clear a missing/expired cookie from any page URL. Action IDs are not
 * path-bound, so we cannot safely require a session by pathname alone.
 *
 * Authenticated `mustChangePassword` sessions may only invoke actions from
 * `/account/change-password` (or public paths). See `docs/authz-matrix.md`.
 */
async function handleServerAction(request: NextRequest) {
  const { pathname } = request.nextUrl
  const isPublic = matchesPath(pathname, PUBLIC_PATHS)
  const isPasswordChange =
    pathname === PASSWORD_CHANGE_PATH ||
    pathname.startsWith(`${PASSWORD_CHANGE_PATH}/`)

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value
  const secret = process.env.AUTH_SECRET ?? ""
  const session = await parseSessionTokenEdge(token, secret)

  if (!session) {
    return NextResponse.next()
  }

  if (session.mustChangePassword && !isPasswordChange && !isPublic) {
    return actionPasswordChangeRequired()
  }

  return NextResponse.next()
}

export async function proxy(request: NextRequest) {
  if (isServerAction(request)) {
    return handleServerAction(request)
  }

  const { pathname } = request.nextUrl
  const isPublic = matchesPath(pathname, PUBLIC_PATHS)
  const isPasswordChange =
    pathname === PASSWORD_CHANGE_PATH ||
    pathname.startsWith(`${PASSWORD_CHANGE_PATH}/`)

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value
  const secret = process.env.AUTH_SECRET ?? ""
  const session = await parseSessionTokenEdge(token, secret)

  if (!session && !isPublic) {
    if (isApiPath(pathname)) {
      return apiAuthFailure(401)
    }

    const loginUrl = request.nextUrl.clone()
    loginUrl.pathname = "/login"
    loginUrl.searchParams.set(
      "next",
      `${pathname}${request.nextUrl.search}`,
    )
    return NextResponse.redirect(loginUrl)
  }

  // `/login` with a cookie is not redirected here: the edge cannot see whether
  // the session was revoked, so the login page itself (which checks the DB)
  // decides. Redirecting here would loop for revoked/suspended sessions.

  if (
    session?.mustChangePassword &&
    !isPasswordChange &&
    !isPublic
  ) {
    if (isApiPath(pathname)) {
      return apiAuthFailure(403)
    }

    const changeUrl = request.nextUrl.clone()
    changeUrl.pathname = PASSWORD_CHANGE_PATH
    changeUrl.searchParams.set(
      "next",
      `${pathname}${request.nextUrl.search}`,
    )
    return NextResponse.redirect(changeUrl)
  }

  // Help & requests and the Help desk now live in Messages: old links
  // (bookmarks, notifications, emails) land on the same request or view.
  // The Inbox is now the To do tab of Notifications.
  const legacy =
    legacyHelpDeskTarget(pathname, request.nextUrl.searchParams) ??
    legacyInboxTarget(pathname, request.nextUrl.searchParams)
  if (legacy) {
    return NextResponse.redirect(new URL(legacy, request.url))
  }

  return NextResponse.next()
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
}
