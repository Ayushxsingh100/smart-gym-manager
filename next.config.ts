import type { NextConfig } from 'next';

const isNetlify = process.env.NETLIFY === 'true';

const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self' https://wa.me",
].join('; ');

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Use standalone output for minimal AMD64/ARM64 Docker images;
  // let Netlify's Next.js runtime manage packaging when building on Netlify.
  ...(isNetlify ? {} : { output: 'standalone' as const }),
  headers: async () => [
    {
      source: '/(.*)',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
        { key: 'Content-Security-Policy', value: CSP },
      ],
    },
  ],
};

export default nextConfig;
