import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  async redirects() {
    return [
      {
        source: '/leads',
        destination: '/clients',
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
