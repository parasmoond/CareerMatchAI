// Vite's local /api proxy is replaced by a same-origin rewrite in production.
// Read this only at deployment time. Never put backend secrets in the browser.
const origin = URL.parse(process.env.API_ORIGIN?.trim() ?? "")
if (!origin || origin.protocol !== "https:" || origin.username || origin.password ||
    origin.hostname.endsWith(".invalid") || ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname) ||
    origin.pathname !== "/" || origin.search || origin.hash) {
  throw new Error("Set API_ORIGIN to the HTTPS origin of the FastAPI service, without /api.")
}

export const config = {
  framework: "vite",
  headers: [{
    source: "/(.*)",
    headers: [
      { key: "Content-Security-Policy", value: [
        "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:", "font-src 'self' data:", "media-src 'self' blob:",
        "object-src 'none'", "frame-ancestors 'none'", "base-uri 'none'", "form-action 'self'",
      ].join("; ") },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      { key: "Strict-Transport-Security", value: "max-age=31536000" },
    ],
  }],
  rewrites: [
    { source: "/api/:path*", destination: origin.origin + "/:path*" },
    // Serve the React app on direct visits without masking missing static files.
    ...["/login", "/signup", "/forgot-password", "/reset-password"].map(source => ({
      source, destination: "/index.html",
    })),
  ],
}
