import type { NextConfig } from "next";

const isProd = process.env.NODE_ENV === 'production';
const isGitHubPages = process.env.GITHUB_ACTIONS === 'true';

const nextConfig: NextConfig = {
  // Enable static export for GitHub Pages demo
  output: isGitHubPages ? 'export' : undefined,
  
  // Base path for GitHub Pages
  basePath: isGitHubPages ? '/ApolloTyreVision' : '',
  
  // Asset prefix for GitHub Pages
  assetPrefix: isGitHubPages ? '/ApolloTyreVision/' : '',
  
  // Image optimization disabled for static export
  images: {
    unoptimized: isGitHubPages,
  },
  
  // Trailing slash for static hosting compatibility
  trailingSlash: isGitHubPages,
};

export default nextConfig;
