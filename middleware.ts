import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'

/**
 * Lightweight cookie-based route guard.
 *
 * - Redirects unauthenticated requests to /login (except /login itself and
 *   static/_next/api assets).
 * - Redirects already-authenticated requests away from /login to /.
 *
 * Full database-backed session validation happens inside getSession() /
 * requireSession() on each route, so this middleware only handles the cookie
 * presence fast-path.
 */
export function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname

  const isStatic =
    pathname.startsWith('/_next') ||
    pathname.startsWith('/api/') ||
    pathname.startsWith('/favicon.ico') ||
    pathname.startsWith('/icon') ||
    pathname.startsWith('/apple-icon') ||
    pathname.startsWith('/placeholder')

  if (isStatic) {
    return NextResponse.next()
  }

  const token = request.cookies.get('pos_session')?.value
  const isLogin = pathname === '/login'

  if (!token && !isLogin) {
    return NextResponse.redirect(new URL('/login', request.url))
  }

  if (token && isLogin) {
    return NextResponse.redirect(new URL('/', request.url))
  }

  return NextResponse.next()
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|svg|ico|css|js)$).*)'],
}
