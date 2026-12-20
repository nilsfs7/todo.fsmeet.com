import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { SESSION_COOKIE, readSessionToken } from "./lib/session-token";
import { publicOrigin } from "./lib/site";

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const returnTo = `${pathname}${request.nextUrl.search}`;
  if (
    pathname === "/api" ||
    pathname === "/api/openapi.json" ||
    pathname.startsWith("/api/swagger-ui/") ||
    pathname.startsWith("/api/auth") ||
    pathname === "/api/v1" ||
    pathname.startsWith("/api/v1/") ||
    pathname === "/login"
  ) {
    return NextResponse.next();
  }

  const session = readSessionToken(request.cookies.get(SESSION_COOKIE)?.value);
  if (session) {
    const headers = new Headers(request.headers);
    headers.set("x-todo-path", returnTo);
    return NextResponse.next({ request: { headers } });
  }

  const login = new URL("/login", publicOrigin(request));
  if (pathname !== "/") login.searchParams.set("returnTo", returnTo);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};
