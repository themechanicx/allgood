import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import type { ReactNode } from 'react';
import { Providers } from '@/components/Providers';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});

const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? 'https://allgood-chat.vercel.app').replace(
  /\/$/,
  '',
);

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: 'allgood?',
    template: '%s · allgood?',
  },
  description: 'allgood? — Private real-time messaging, HD calls, Zero-Leak Vault, Live Dub, and Family Scam Shield.',
  applicationName: 'allgood?',
  keywords: [
    'allgood?',
    'allgood',
    'real-time messaging',
    'encrypted chat',
    'video calls',
    'Zero-Leak Vault',
    'Live Dub',
    'Scam Shield',
  ],
  openGraph: {
    type: 'website',
    siteName: 'allgood?',
    title: 'allgood? — Private Messaging & Calls',
    description:
      'Real-time messaging, HD video calls, Zero-Leak Vault, Live Dub translation, and Family Scam Shield.',
    url: siteUrl,
  },
  twitter: {
    card: 'summary_large_image',
    title: 'allgood? — Private Messaging & Calls',
    description:
      'Real-time messaging, HD video calls, Zero-Leak Vault, Live Dub translation, and Family Scam Shield.',
  },
  appleWebApp: {
    capable: true,
    title: 'allgood?',
    statusBarStyle: 'default',
  },
  icons: {
    icon: [
      { url: '/favicon.ico?v=3', sizes: '32x32' },
      { url: '/icon.svg?v=3', type: 'image/svg+xml' },
      { url: '/icon-192.png?v=3', sizes: '192x192', type: 'image/png' },
    ],
    apple: [{ url: '/icon-192.png?v=3', sizes: '192x192', type: 'image/png' }],
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  interactiveWidget: 'resizes-content',
  colorScheme: 'light dark',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#5236F5' },
    { media: '(prefers-color-scheme: dark)', color: '#14122B' },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <body className="antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
