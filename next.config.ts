import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  ...(process.env.NODE_ENV==="development"&&process.env.APPICEL_SUPPORT_PREVIEW==="1"&&process.env.NEXT_PUBLIC_SUPABASE_URL==="https://axvkqoehexqjfwapnfwt.supabase.co"?{distDir:".next-support"}:{}),
};

export default nextConfig;
