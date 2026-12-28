import type { NextConfig } from "next";

// Everything comes from this website and nothing else may show it in a frame. Next.js writes small scripts
// into its pages, and React writes styles, so those two have to stay allowed.
const POLICY = [
  "default-src 'self'", `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`, "style-src 'self' 'unsafe-inline'", "img-src 'self' data:",
  "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
].join("; ");

const config: NextConfig = {
  poweredByHeader: false,
  // The container gets a small copy of the website with only the packages it uses.
  output: process.env.SMALL_COPY === "yes" ? "standalone" : undefined,
  serverExternalPackages: ["pg", "pdfkit"],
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
          // Which version has answered, for measuring a release.
          ...(process.env.NEXT_DEPLOYMENT_ID ? [{ key: "X-Version", value: process.env.NEXT_DEPLOYMENT_ID }] : []),
        ],
      },
      { source: "/icon.svg", headers: [{ key: "Content-Type", value: "image/svg+xml; charset=utf-8" }] },
    ];
  },
};

export default config;
