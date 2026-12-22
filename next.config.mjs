/** @type {import('next').NextConfig} */
// GitHub Pages serves this project at /ai-agent-weekly/ (a subpath), so the
// static export needs a basePath + assetPrefix there. Local dev and root-path
// hosting stay at '/' unless NEXT_PUBLIC_BASE_PATH is set at build time.
const basePath = process.env.NEXT_PUBLIC_BASE_PATH || '';

const nextConfig = {
  output: 'export',
  distDir: '.next-site',
  trailingSlash: true,
  images: { unoptimized: true },
  ...(basePath ? { basePath, assetPrefix: basePath } : {}),
  experimental: {
    serverActions: { bodySizeLimit: '1mb' },
  },
};

export default nextConfig;
