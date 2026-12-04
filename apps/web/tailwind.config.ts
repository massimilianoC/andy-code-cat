import type { Config } from "tailwindcss";

const config: Config = {
    content: [
        "./app/**/*.{js,ts,jsx,tsx,mdx}",
        "./components/**/*.{js,ts,jsx,tsx,mdx}",
        "./lib/**/*.{js,ts,jsx,tsx}",
    ],
    // Disable Tailwind's CSS reset — the existing dark-theme globals.css
    // provides base styles and must not be overridden.
    corePlugins: { preflight: false },
    theme: {
        extend: {
            colors: {
                // Dark-theme palette keyed to the existing CSS design tokens
                background: "#0f1117",
                foreground: "#e8eaf0",
                card: {
                    DEFAULT: "#1a1d27",
                    foreground: "#e8eaf0",
                },
                popover: {
                    DEFAULT: "#1a1d27",
                    foreground: "#e8eaf0",
                },
                primary: {
                    DEFAULT: "#6366f1",
                    foreground: "#ffffff",
                },
                secondary: {
                    DEFAULT: "#22263a",
                    foreground: "#7c82a0",
                },
                muted: {
                    DEFAULT: "#22263a",
                    foreground: "#7c82a0",
                },
                accent: {
                    DEFAULT: "#818cf8",
                    foreground: "#0f1117",
                },
                destructive: {
                    DEFAULT: "#ef4444",
                    foreground: "#ffffff",
                },
                border: "#2e3248",
                input: "#22263a",
                ring: "#6366f1",
                success: "#22c55e",
                // UI design system v2 (docs/guides/UI_DESIGN_SYSTEM.md §4) — additive tokens.
                warning: {
                    DEFAULT: "#f59e0b",
                    foreground: "#1b1500",
                },
                "border-strong": "#434a64",
                surface: {
                    DEFAULT: "#1a1d27",
                    2: "#22263a",
                    3: "#2a2f45",
                },
                faint: "#7a81a0",
                "muted-strong": "#a2a8c3",
                // Section accents (§4.1b): one hue per Project Hub section, used on icon tiles only.
                section: {
                    info: "#38bdf8",
                    brief: "#fbbf24",
                    data: "#34d399",
                    arcade: "#f472b6",
                    record: "#a78bfa",
                    analytics: "#60a5fa",
                    media: "#fb923c",
                    settings: "#94a3b8",
                },
            },
            fontSize: {
                // Type scale (§4.2) — the minimum readable size is caption (12px).
                caption: ["12px", { lineHeight: "16px" }],
                label: ["13px", { lineHeight: "18px" }],
                body: ["14px", { lineHeight: "21px" }],
                "title-sm": ["15px", { lineHeight: "22px" }],
                title: ["20px", { lineHeight: "28px" }],
                hero: ["34px", { lineHeight: "40px" }],
            },
            borderRadius: {
                lg: "8px",
                md: "6px",
                sm: "4px",
            },
            fontFamily: {
                sans: ["Inter", "ui-sans-serif", "system-ui", "sans-serif"],
            },
        },
    },
    plugins: [],
};

export default config;
