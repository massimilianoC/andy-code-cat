/** @type {import('next').NextConfig} */
const nextConfig = {
    experimental: {
        typedRoutes: false
    },
    // Published sites are served at /{slug}/ and need their trailing slash (relative style.css,
    // script.js). middleware.ts restores the default /x/ -> /x redirect for app routes.
    skipTrailingSlashRedirect: true,
    // The app does not use next/image. With the optimizer off, /_next/image answers 404, which closes
    // the Image Optimization API advisories of next 14 (RCE via AVIF/SVG, DoS, unbounded disk cache)
    // until the major upgrade (docs/project/KNOWN_ISSUES.md, "Dependencies").
    images: { unoptimized: true },
};

export default nextConfig;
