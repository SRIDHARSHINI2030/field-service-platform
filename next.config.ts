import type { NextConfig } from "next";

// Everything comes from this website and nothing else may show it in a frame. Next.js writes small scripts
// into its pages, and React writes styles, so those two have to stay allowed.
const POLICY = [
  "default-src 'self'", `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`, "style-src 'self' 'unsafe-inline'", "img-src 'self' data:",
  "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
].join("; ");

const config: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ["pg", "pdfkit"],
  // In the demo, the page of the stand-in for the card company has to be reachable for visitors.
  async rewrites() {
    return process.env.DEMO === "yes" ? [{ source: "/card/:id", destination: "http://127.0.0.1:4242/pay/:id" }] : [];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          // Browsers follow this one only when the page came over https.
          { key: "Strict-Transport-Security", value: "max-age=63072000" },
          { key: "Content-Security-Policy", value: POLICY },
        ],
      },
      { source: "/icon.svg", headers: [{ key: "Content-Type", value: "image/svg+xml; charset=utf-8" }] },
    ];
  },
};

export default config;
