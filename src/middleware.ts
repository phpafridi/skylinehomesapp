import { NextResponse, type NextRequest } from 'next/server';
import { jwtVerify } from 'jose';

const PUBLIC = ['/login', '/first-run', '/brand', '/s']; // /s/… = documents sent on WhatsApp (private link, checked by the page)

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC.some((p) => pathname === p || pathname.startsWith(p + '/'))) return NextResponse.next();
  const token = req.cookies.get('skyline_session')?.value;
  const key = process.env.AUTH_SECRET || '';
  if (token && key.length >= 32) {
    try {
      await jwtVerify(token, new TextEncoder().encode(key), { algorithms: ['HS256'] });
      const headers = new Headers(req.headers);
      headers.set('x-pathname', pathname);
      return NextResponse.next({ request: { headers } });
    } catch {
      /* fall through */
    }
  }
  const url = req.nextUrl.clone();
  url.pathname = '/login';
  url.search = '';
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ['/((?!_next/|favicon.ico|.*\\.(?:png|jpg|svg|ico|css|js)$).*)'],
};
