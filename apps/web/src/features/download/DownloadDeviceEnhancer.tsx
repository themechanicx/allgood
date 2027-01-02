'use client';

import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { DOWNLOAD_LINKS, RELEASE_TAG } from '@/lib/downloads';

type DetectedOs = 'windows' | 'android' | 'mac' | 'linux' | 'ios' | 'unknown';

function detectVisitorOs(): DetectedOs {
  if (typeof navigator === 'undefined') return 'unknown';
  const ua = (navigator.userAgent || '').toLowerCase();
  const platform = (navigator.platform || '').toLowerCase();
  if (/android/.test(ua)) return 'android';
  if (/iphone|ipad|ipod/.test(ua)) return 'ios';
  if (/win/.test(platform) || /windows/.test(ua)) return 'windows';
  if (/mac/.test(platform) || /mac os x/.test(ua)) return 'mac';
  if (/linux/.test(platform) || /linux/.test(ua)) return 'linux';
  return 'unknown';
}

function useDetectedOs(): DetectedOs {
  const [os, setOs] = useState<DetectedOs>('unknown');
  useEffect(() => {
    setOs(detectVisitorOs());
  }, []);
  return os;
}

export function DeviceRecommendedBadge({ target }: { target: 'desktop' | 'android' }) {
  const os = useDetectedOs();
  const recommended =
    target === 'desktop'
      ? os === 'windows' || os === 'mac' || os === 'linux'
      : os === 'android';

  if (recommended) {
    return (
      <span className="rounded-full border border-border bg-accent px-2.5 py-1 text-[11px] font-medium text-foreground">
        Recommended for your device
      </span>
    );
  }
  return <span className="font-mono text-[11px] text-muted-foreground">{RELEASE_TAG}</span>;
}

export function DesktopDownloadActions() {
  const os = useDetectedOs();

  const primaryDesktop =
    os === 'mac'
      ? {
          label: 'Download for macOS (.dmg)',
          href: DOWNLOAD_LINKS.macDmg,
          file: 'AllGood-macOS.dmg',
        }
      : os === 'linux'
        ? {
            label: 'Download for Linux (.AppImage)',
            href: DOWNLOAD_LINKS.linuxAppImage,
            file: 'AllGood-Linux.AppImage',
          }
        : {
            label: 'Download for Windows (.exe)',
            href: DOWNLOAD_LINKS.windowsSetup,
            file: 'AllGood-Windows-Setup.exe',
          };

  const secondaryDesktopLinks = [
    ...(os !== 'windows' && os !== 'unknown' && os !== 'android' && os !== 'ios'
      ? [{ label: 'Windows (.exe)', href: DOWNLOAD_LINKS.windowsSetup }]
      : []),
    { label: 'Windows Portable (.exe)', href: DOWNLOAD_LINKS.windowsPortable },
    ...(os !== 'mac' ? [{ label: 'macOS (.dmg)', href: DOWNLOAD_LINKS.macDmg }] : []),
    ...(os !== 'linux'
      ? [{ label: 'Linux (.AppImage)', href: DOWNLOAD_LINKS.linuxAppImage }]
      : []),
  ];

  return (
    <>
      <a
        href={primaryDesktop.href}
        download={primaryDesktop.file}
        className="mt-6 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <Download className="size-4 shrink-0" aria-hidden="true" />
        <span>{primaryDesktop.label}</span>
      </a>

      <div className="mt-3 flex flex-wrap gap-2">
        {secondaryDesktopLinks.map((item) => (
          <a
            key={item.label}
            href={item.href}
            download
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-medium text-muted-foreground transition-colors hover:border-foreground/25 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <Download className="size-3 shrink-0" aria-hidden="true" />
            <span>{item.label}</span>
          </a>
        ))}
      </div>
    </>
  );
}

export function WebBarLeadText() {
  const os = useDetectedOs();
  return (
    <span className="font-medium text-foreground">
      {os === 'ios' ? 'On iPhone or iPad?' : 'On iPhone, iPad, or prefer zero install?'}
    </span>
  );
}
