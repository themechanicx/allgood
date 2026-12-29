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

const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? 'https://relay-two-woad.vercel.app').replace(
  /\/$/,
  '',
);

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: 'Relay',
    template: '%s · Relay',
  },
  description: 'The Communication Network — real-time messaging, calls, communities, and mini apps.',
  applicationName: 'Relay',
  keywords: [
    'Relay',
    'real-time messaging',
    'encrypted chat',
    'video calls',
    'Zero-Leak Vault',
    'Live Dub',
    'Scam Shield',
  ],
  openGraph: {
    type: 'website',
    siteName: 'Relay',
    title: 'Relay — The Communication Network',
    description:
      'Real-time messaging, HD video calls, Zero-Leak Vault, Live Dub translation, and Family Scam Shield.',
    url: siteUrl,
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Relay — The Communication Network',
    description:
      'Real-time messaging, HD video calls, Zero-Leak Vault, Live Dub translation, and Family Scam Shield.',
  },
  appleWebApp: {
    capable: true,
    title: 'Relay',
    statusBarStyle: 'default',
  },
  icons: {
    icon: [
      { url: '/icon.svg?v=2', type: 'image/svg+xml' },
      { url: '/icon-192.png?v=2', sizes: '192x192', type: 'image/png' },
    ],
    apple: [{ url: '/icon-192.png?v=2', sizes: '192x192', type: 'image/png' }],
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  interactiveWidget: 'resizes-content',
  colorScheme: 'light dark',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#075E54' },
    { media: '(prefers-color-scheme: dark)', color: '#0B141A' },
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
