import NextAuth from "next-auth";
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { buildBaseAuthConfig } from "@/server/auth/base-config";
import {
  isApiPath,
  isCronPath,
  isPublicPath,
  isPwaPath,
  signInRedirect,
} from "@/server/auth/routes";
import { getConfig } from "@/server/config";
import { isLoopbackHost } from "@/server/http/dev-hosts";

/*
 * An optimistic guard, and only that.
 *
 * Next's own documentation is explicit that proxy is not a session management
 * or authorization solution, and this follows that: it redirects visitors who
 * clearly have no session, so they are not shown a shell that cannot load.
 * Every handler still calls requireUser/requireRole, because a request can
 * reach a route without passing here.
 *
 * Built from the base config rather than the full one: verifying a JWT needs
 * no database, so the proxy never opens a pool. Next 16 runs proxy on Node, so
 * it can read config.yaml like any handler. The function form defers that read
 * until the first request, keeping `next build` free of the file (D-13-4).
 */
const { auth } = NextAuth(() => buildBaseAuthConfig(getConfig()));

const guard = auth((request) => {
  const { pathname, search } = request.nextUrl;

  if (isPublicPath(pathname) || request.auth) {
    const response = NextResponse.next();
    /*
     * Pages that get this far are never stored or restored. Signed in, Back
     * after signing out would otherwise bring the old page back from the
     * browser's own cache (or bfcache) - the shell with every request failing
     * 401 - rather than asking the server, which would redirect to sign-in.
     * no-store also keeps a page out of bfcache in Chromium.
     *
     * /sign-in too, though it renders per request (D-14-10) and is public: a
     * shared cache keeping it would answer later visitors without the CSRF
     * cookie their first visit needs (D-32-19), or with the one it set (#150).
     * This holds however Next renders the page.
     */
    if (!isApiPath(pathname)) {
      response.headers.set("Cache-Control", "no-store");
    }
    return response;
  }

  /*
   * API callers get a 401 in the contract's envelope rather than a redirect
   * to an HTML page, which a fetch() could not do anything useful with.
   */
  if (isApiPath(pathname)) {
    return NextResponse.json(
      { error: { code: "unauthenticated", message: "Sign in to continue." } },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  return NextResponse.redirect(new URL(signInRedirect(pathname, search), request.nextUrl.href));
});

/*
 * With the function form of NextAuth, auth(handler) is a promise of the
 * wrapped handler at runtime although typed as the handler itself. Next
 * rejects a default export that is not a function, so the promise is awaited
 * per request instead of exported directly. The wrapped handler always
 * answers with a fresh Response, onto which Auth.js has copied its cookies.
 */
type AuthWrapped = (request: NextRequest, event: NextFetchEvent) => Promise<Response>;

export default async function proxy(request: NextRequest, event: NextFetchEvent) {
  /*
   * next dev answers only to its own machine's names (#124). A DNS-rebound
   * page reaches it under the attacker's name, which the browser sends as
   * Host; X-Forwarded-Host is never read, since such a page can set it. Next
   * inlines NODE_ENV, so a production build drops this branch.
   */
  if (process.env.NODE_ENV === "development" && !isLoopbackHost(request.headers.get("host"))) {
    return NextResponse.json(
      {
        error: {
          code: "forbidden",
          message: "This development server answers only on localhost.",
        },
      },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }
  /*
   * The PWA files never reach auth(): its session check mints a CSRF cookie on
   * any request that arrives without one, and these are fetched cookieless.
   * WebKit stores the cookie from its worker update check anyway, so the
   * member's token was swapped mid sign-out and Auth.js refused it as
   * MissingCSRF. /sign-in still goes through: its cookie arriving with the page
   * is what stops the form's first auth requests each minting their own.
   */
  if (isPwaPath(request.nextUrl.pathname) || isCronPath(request.nextUrl.pathname)) {
    return NextResponse.next();
  }
  const middleware = (await Promise.resolve(guard)) as unknown as AuthWrapped;
  const response = await middleware(request, event);
  /*
   * Auth.js adds its cookies after the guard has answered: a CSRF token, a
   * callback URL, a refreshed session. A shared cache keeping any of those
   * responses would hand that cookie to everyone it served (#150).
   */
  if (response.headers.has("set-cookie")) {
    response.headers.set("Cache-Control", "no-store");
  }
  return response;
}

export const config = {
  /* Everything except Next's own assets and static files. */
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
