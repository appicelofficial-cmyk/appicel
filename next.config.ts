import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  ...(process.env.NODE_ENV==="development"&&process.env.APPICEL_SUPPORT_PREVIEW==="1"&&process.env.NEXT_PUBLIC_SUPABASE_URL==="https://axvkqoehexqjfwapnfwt.supabase.co"?{distDir:".next-support"}:{}),
  // Opt-in local phone preview. Keep its development output separate from the
  // PC preview and production build; permit only the detected private address.
  ...(process.env.NODE_ENV==="development"&&process.env.APPICEL_PREVIEW_LAN_IP?{
    distDir:".next-lan",
    allowedDevOrigins:[process.env.APPICEL_PREVIEW_LAN_IP],
  }:{}),
};

export default nextConfig;
