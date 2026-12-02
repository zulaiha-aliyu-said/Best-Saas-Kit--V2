import { auth } from "@/lib/auth"

export default auth((req) => {
  // Define protected routes
  const protectedPaths = ['/dashboard', '/admin', '/api/chat', '/api/usage', '/api/test-ai']
  
  // Allow access to settings pages for testing
  const isSettingsPage = req.nextUrl.pathname.startsWith('/dashboard/settings') || 
                        req.nextUrl.pathname.startsWith('/admin/settings')
  
  const isProtectedPath = protectedPaths.some(path =>
    req.nextUrl.pathname.startsWith(path)
  )

  // Allow access to protected routes only if user has a session
  // Exception: Allow settings pages for testing
  if (isProtectedPath && !req.auth && !isSettingsPage) {
    const newUrl = new URL('/auth/signin', req.nextUrl.origin)
    return Response.redirect(newUrl)
  }
})

export const config = {
  // Public pages must not invoke this middleware. Auth runs only where a session is required.
  matcher: [
    "/dashboard",
    "/dashboard/:path*",
    "/admin",
    "/admin/:path*",
    "/api/chat",
    "/api/chat/:path*",
    "/api/usage",
    "/api/usage/:path*",
    "/api/test-ai",
    "/api/test-ai/:path*",
  ],
};
