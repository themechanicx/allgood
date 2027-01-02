import Link from 'next/link';
import {
  ArrowUpRight,
  Check,
  Download,
  Globe,
  Monitor,
  Smartphone,
} from 'lucide-react';
import { DOWNLOAD_LINKS, RELEASE_PAGE_URL } from '@/lib/downloads';
import {
  DesktopDownloadActions,
  DeviceRecommendedBadge,
  WebBarLeadText,
} from './DownloadDeviceEnhancer';

export function DownloadSection() {
  return (
    <div className="flex w-full flex-col gap-5">
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        {/* Desktop Card */}
        <article className="flex flex-col justify-between rounded-2xl border border-border bg-card p-6 sm:p-7">
          <div>
            <div className="flex items-start justify-between gap-3">
              <span className="inline-flex size-11 items-center justify-center rounded-xl border border-border bg-muted text-foreground">
                <Monitor className="size-5" aria-hidden="true" />
              </span>
              <DeviceRecommendedBadge target="desktop" />
            </div>

            <h3 className="mt-5 text-xl font-semibold tracking-tight text-foreground">
              allgood? for Desktop
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
              Windows 10/11 · macOS · Linux — full background calls, system tray, and 1-tap Google
              Sign-In.
            </p>

            <DesktopDownloadActions />
          </div>

          <ul className="mt-6 flex flex-col gap-2.5 border-t border-border/70 pt-5 text-sm text-muted-foreground">
            {[
              'Runs silently in system tray with incoming call popup & ringtone',
              'Same account syncs live with your mobile app',
              'Auto-updates with every web release',
            ].map((point) => (
              <li key={point} className="flex items-start gap-2.5">
                <Check className="mt-0.5 size-4 shrink-0 text-foreground" aria-hidden="true" />
                <span>{point}</span>
              </li>
            ))}
          </ul>
        </article>

        {/* Android Card */}
        <article className="flex flex-col justify-between rounded-2xl border border-border bg-card p-6 sm:p-7">
          <div>
            <div className="flex items-start justify-between gap-3">
              <span className="inline-flex size-11 items-center justify-center rounded-xl border border-border bg-muted text-foreground">
                <Smartphone className="size-5" aria-hidden="true" />
              </span>
              <DeviceRecommendedBadge target="android" />
            </div>

            <h3 className="mt-5 text-xl font-semibold tracking-tight text-foreground">
              allgood? for Android
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
              Android 10+ — native lock-screen calling, background alerts, and full mobile
              workspace.
            </p>

            <a
              href={DOWNLOAD_LINKS.androidApk}
              download="AllGood-Android.apk"
              className="mt-6 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <Download className="size-4 shrink-0" aria-hidden="true" />
              <span>Download Android APK</span>
            </a>

            <p className="mt-3 flex h-8 items-center text-xs text-muted-foreground">
              Direct APK · No Play Store needed · Safe sideload
            </p>
          </div>

          <ul className="mt-6 flex flex-col gap-2.5 border-t border-border/70 pt-5 text-sm text-muted-foreground">
            {[
              'Full-screen incoming calls over lock screen',
              'Call & chat seamlessly with PC and mobile contacts',
              '1-tap Google account sign-in & phone number login',
            ].map((point) => (
              <li key={point} className="flex items-start gap-2.5">
                <Check className="mt-0.5 size-4 shrink-0 text-foreground" aria-hidden="true" />
                <span>{point}</span>
              </li>
            ))}
          </ul>
        </article>
      </div>

      {/* Slim Web / iOS Bar */}
      <div className="flex flex-col items-start justify-between gap-3 rounded-2xl border border-border/80 bg-card/60 px-5 py-4 sm:flex-row sm:items-center">
        <div className="flex items-center gap-3">
          <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-muted text-foreground">
            <Globe className="size-4" aria-hidden="true" />
          </span>
          <p className="text-sm text-muted-foreground">
            <WebBarLeadText /> Use allgood? directly in any browser or add it to your Home Screen.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 sm:shrink-0">
          <Link
            href="/chat"
            prefetch={false}
            className="inline-flex h-9 items-center rounded-lg border border-border bg-background px-3.5 text-xs font-semibold text-foreground transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Open allgood? Web
          </Link>
          <a
            href={RELEASE_PAGE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-9 items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <span>All release files</span>
            <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </a>
        </div>
      </div>
    </div>
  );
}
