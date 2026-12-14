import type {Metadata, Viewport} from 'next';
import { iconUrl } from '@/lib/brand-icons';
import './globals.css';
import { Inter, JetBrains_Mono } from "next/font/google";
import { cn } from "@/lib/utils";
import { AppLayout } from '@/components/layout/AppLayout';
import { ThemeProvider } from '@/components/layout/ThemeProvider';
import { QueryProvider } from '@/components/providers/QueryProvider';
import { AuthProvider } from '@/components/providers/AuthProvider';
import { Toaster } from '@/components/api/toast';
import { siteUrl } from '@/lib/site-url';

// Inter for all interface and content text (STYLING.md §2). JetBrains Mono only
// for real code (editors, log lines, <pre>). The theme maps them onto
// font-sans / font-mono in globals.css.
const sans = Inter({subsets:['latin'],variable:'--font-ui-sans'});
const mono = JetBrains_Mono({subsets:['latin'],variable:'--font-jetbrains'});

// Static on purpose: anything request-scoped here (headers, cookies) would make
// every route dynamic and every client navigation a server round trip.
export const metadata: Metadata = {
    metadataBase: new URL(siteUrl()),
    title: {
      default: 'Ibrahim - Observability Platform',
      template: '%s · Ibrahim',
    },
    description: 'Deep data exploration and dashboard visualization',
    applicationName: 'Ibrahim',
    manifest: iconUrl('/site.webmanifest'),
    icons: {
      icon: [
        { url: iconUrl('/favicon.ico'), sizes: 'any' },
        { url: iconUrl('/icon.svg'), type: 'image/svg+xml' },
        { url: iconUrl('/favicon-16x16.png'), type: 'image/png', sizes: '16x16' },
        { url: iconUrl('/favicon-32x32.png'), type: 'image/png', sizes: '32x32' },
        { url: iconUrl('/android-chrome-192x192.png'), type: 'image/png', sizes: '192x192' },
        { url: iconUrl('/android-chrome-512x512.png'), type: 'image/png', sizes: '512x512' },
      ],
      shortcut: iconUrl('/favicon.ico'),
      apple: [{ url: iconUrl('/apple-touch-icon.png'), sizes: '180x180', type: 'image/png' }],
    },
    appleWebApp: {
      capable: true,
      title: 'Ibrahim',
      statusBarStyle: 'black-translucent',
    },
    openGraph: {
      type: 'website',
      siteName: 'Ibrahim',
      title: 'Ibrahim - Observability Platform',
      description: 'Deep data exploration and dashboard visualization',
      url: '/',
      images: [{ url: '/brand/ibrahim-og.png', width: 1200, height: 630, alt: 'Ibrahim' }],
    },
    twitter: {
      card: 'summary_large_image',
      title: 'Ibrahim - Observability Platform',
      description: 'Deep data exploration and dashboard visualization',
      images: ['/brand/ibrahim-og.png'],
    },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#03061b' },
  ],
};

export default function RootLayout({children}: {children: React.ReactNode}) {
  return (
    <html lang="en" className={cn("font-sans", sans.variable, mono.variable)} suppressHydrationWarning>
      <body suppressHydrationWarning>
        <ThemeProvider>
          <QueryProvider>
            <AuthProvider>
              <AppLayout>{children}</AppLayout>
              <Toaster />
            </AuthProvider>
          </QueryProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}



