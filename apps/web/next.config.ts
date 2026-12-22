import type { NextConfig } from 'next';

const config: NextConfig = {
  poweredByHeader: false,
  experimental: {
    // Bill PDFs (up to 5 MB) are uploaded through a server action; the default limit is 1 MB.
    serverActions: { bodySizeLimit: '6mb' },
  },
};

export default config;
