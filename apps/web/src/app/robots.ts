import type { MetadataRoute } from 'next';

const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? 'https://relay-two-woad.vercel.app').replace(
  /\/$/,
  '',
);

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/', '/login', '/signup', '/privacy', '/terms', '/status'],
        disallow: ['/chat', '/api/', '/call/', '/join/', '/share'],
      },
    ],
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}
