/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'export',
  distDir: '.next-site',
  trailingSlash: true,
  images: { unoptimized: true },
  experimental: {
    serverActions: { bodySizeLimit: '1mb' },
  },
};

export default nextConfig;
