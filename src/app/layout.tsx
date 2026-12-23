import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'GymNiti',
  description: 'Simple, mobile-first gym management for local gym owners.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
