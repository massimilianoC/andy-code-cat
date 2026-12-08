/** Shared fixtures for the web-reference tests: a plausible page measurement. */
import type { PageExtraction } from "../../../domain/webReference/WebReference";

export function extractionFixture(overrides: Partial<PageExtraction> = {}): PageExtraction {
    return {
        meta: { title: "Studio Rossi", description: "Architettura", lang: "it", og: { "og:image": "https://example.com/og.jpg" }, themeColor: null, canonical: null, generator: null },
        colors: [
            { hex: "#ffffff", role: "background", weight: 900_000 },
            { hex: "#fefefe", role: "background", weight: 100_000 }, // merges into #ffffff
            { hex: "#f4f4f5", role: "background", weight: 200_000 },
            { hex: "#1f2937", role: "text", weight: 50_000 },
            { hex: "#2563eb", role: "accent", weight: 20_000 },
            { hex: "#2463ea", role: "link", weight: 5_000 }, // merges into #2563eb
            { hex: "#f59e0b", role: "gradient", weight: 8_000 },
        ],
        cssVariables: [
            { name: "--color-primary", value: "#2563eb" },
            { name: "--radius", value: "12px" },
            { name: "--tw-ring-offset-width", value: "0px" },
            { name: "--hero-image", value: "url(/x.jpg)" },
        ],
        typography: {
            h1: { family: "\"Playfair Display\", Georgia, serif", sizePx: 56, weight: 700, lineHeight: 1.1, letterSpacingPx: 0, textTransform: "none", italic: false },
            h2: { family: "\"Playfair Display\", Georgia, serif", sizePx: 40, weight: 700, lineHeight: 1.2, letterSpacingPx: 0, textTransform: "none", italic: false },
            h3: null,
            body: { family: "Inter, system-ui, sans-serif", sizePx: 17, weight: 400, lineHeight: 1.6, letterSpacingPx: 0, textTransform: "none", italic: false },
            button: { family: "Inter, sans-serif", sizePx: 15, weight: 600, lineHeight: null, letterSpacingPx: 0.5, textTransform: "uppercase", italic: false },
        },
        loadedFonts: ["Playfair Display", "Inter"],
        radii: [{ px: 12, count: 20 }, { px: 8, count: 6 }, { px: 0, count: 2 }],
        buttonRadii: [{ px: 999, count: 4 }],
        shadows: [{ value: "rgba(0, 0, 0, 0.1) 0px 4px 12px 0px", count: 5 }],
        sectionPaddings: [96, 112, 128, 104],
        gaps: [{ px: 24, count: 10 }, { px: 32, count: 4 }],
        logoCandidates: [{ kind: "img", src: "https://example.com/logo.svg", alt: "Studio Rossi", width: 120, height: 40 }],
        outline: [
            { role: "header", tag: "header", heading: null, heightPx: 80, columns: null, media: null, tone: "light", backgroundHex: "#ffffff" },
            { role: "hero", tag: "section", heading: "Progettiamo spazi", heightPx: 700, columns: 2, media: "right", tone: "light", backgroundHex: "#ffffff" },
            { role: "features", tag: "section", heading: "Servizi", heightPx: 500, columns: 3, media: null, tone: "light", backgroundHex: "#f4f4f5" },
            { role: "footer", tag: "footer", heading: null, heightPx: 200, columns: 3, media: null, tone: "dark", backgroundHex: "#111827" },
        ],
        landmarks: ["header", "nav", "main", "footer"],
        textSample: "Progettiamo spazi che durano. Il nostro studio lavora con te dal primo schizzo al cantiere. Scopri i nostri progetti! Ogni casa nasce da un ascolto attento. Lavoriamo in tutta la regione da vent anni.",
        images: [
            { src: "https://example.com/hero.jpg", alt: "Casa", width: 1200, height: 700, kind: "img" },
            { src: "https://example.com/bg.jpg", alt: "", width: 1440, height: 500, kind: "background" },
        ],
        documentHeight: 3200,
        visibleTextLength: 4000,
        htmlHead: "<html><head><title>Studio Rossi</title></head><body>",
        ...overrides,
    };
}
