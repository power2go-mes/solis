import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: {
    root: process.cwd(),
  },
  images: {
    // Keep local images optimized/resized by Next for faster first paint.
  },
};

export default nextConfig;

