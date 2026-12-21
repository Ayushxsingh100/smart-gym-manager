import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Smart Gym Manager',
  description: 'Independent, lightweight, mobile-first gym management',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        <main className="mx-auto max-w-md px-4 py-6 sm:max-w-2xl">{children}</main>
      </body>
    </html>
  );
}
