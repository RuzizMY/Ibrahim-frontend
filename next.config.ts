import type {NextConfig} from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: false,
  },
  // Allow access to remote image placeholder.
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'picsum.photos',
        port: '',
        pathname: '/**', // This allows any path under the hostname
      },
    ],
  },
  output: 'standalone',
  transpilePackages: ['motion'],
  experimental: {
    // Reuse a visited route's payload for 30s on back/forward and repeat clicks
    // instead of refetching it; page data still comes from React Query's cache.
    staleTimes: { dynamic: 30 },
    // one module holds ~3000 brand marks; only the ones FrameworkMark names should ship
    optimizePackageImports: ['simple-icons'],
  },
};

export default nextConfig;
