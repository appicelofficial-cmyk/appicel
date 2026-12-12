import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async headers() {
    return [{source: "/:path*", headers: [
      {key: "Content-Security-Policy", value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'"},
      {key: "X-Frame-Options", value: "DENY"},
      {key: "X-Content-Type-Options", value: "nosniff"},
      {key: "Referrer-Policy", value: "strict-origin-when-cross-origin"},
      {key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()"},
    ]}, {source: "/admin/:path*", headers: [
      {key: "Referrer-Policy", value: "no-referrer"},
      {key: "X-Robots-Tag", value: "noindex, nofollow"},
    ]}];
  },
  ...(process.env.NODE_ENV==="development"&&process.env.APPICEL_SUPPORT_PREVIEW==="1"&&process.env.NEXT_PUBLIC_SUPABASE_URL==="https://axvkqoehexqjfwapnfwt.supabase.co"?{distDir:".next-support"}:{}),
  // Opt-in local phone preview. Keep its development output separate from the
  // PC preview and production build; permit only the detected private address.
  ...(process.env.NODE_ENV==="development"&&process.env.APPICEL_PREVIEW_LAN_IP?{
    distDir:".next-lan",
    allowedDevOrigins:[process.env.APPICEL_PREVIEW_LAN_IP],
  }:{}),
};

export default nextConfig;
