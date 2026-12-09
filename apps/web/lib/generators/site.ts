import { generatorConfigSchema, type GeneratorConfig } from "@andy-code-cat/contracts";

/**
 * The "Siti" generator of the library (docs/specs/KIOSK_MODE.md §12.7): the GeneratorComposer's rows
 * for a new site. Data only: the engine in packages/contracts turns a selection into the prompt of an
 * ordinary Vibe run, and the format row pins the preset instead of letting the classifier guess.
 */
export const SITE_GENERATOR: GeneratorConfig = generatorConfigSchema.parse({
    id: "site-default",
    version: 1,
    kind: "site",
    icon: "🌐",
    copy: {
        title: { it: "Nuovo sito", en: "New site" },
        briefPlaceholder: { it: "Per chi è il sito e cosa deve fare?", en: "Who is the site for and what should it do?" },
        featuresTitle: { it: "Scegli le caratteristiche del tuo sito", en: "Choose your site's features" },
        cta: { it: "Avvia Vibe", en: "Start Vibe" },
    },
    wheels: [
        {
            key: "type", label: { it: "Tipo di sito", en: "Kind of site" }, icon: "🧭", role: "format",
            options: [
                { id: "showcase", label: { it: "Vetrina", en: "Showcase" }, icon: "🏪", presetId: "website", prompt: "showcase website for a small business" },
                { id: "landing", label: { it: "Landing", en: "Landing page" }, icon: "🚀", presetId: "landing", prompt: "single-page landing page that leads the visitor to one action" },
                { id: "multipage", label: { it: "Più pagine", en: "Multi-page" }, icon: "📚", presetId: "website-multipage", prompt: "multi-page website with a home page, an about page and a contact page" },
                { id: "booking", label: { it: "Prenotazioni", en: "Bookings" }, icon: "📅", presetId: "form", prompt: "website built around a booking or request form" },
            ],
        },
        {
            key: "audience", label: { it: "Pubblico", en: "Audience" }, icon: "👥", role: "content",
            options: [
                { id: "local", label: { it: "Clienti di zona", en: "Local customers" }, icon: "🏘️", prompt: "people who live or work nearby" },
                { id: "families", label: { it: "Famiglie", en: "Families" }, icon: "👨‍👩‍👧", prompt: "families with children" },
                { id: "young", label: { it: "Giovani", en: "Young people" }, icon: "🧑‍🎤", prompt: "young people, mostly on their phones" },
                { id: "business", label: { it: "Professionisti", en: "Professionals" }, icon: "💼", prompt: "professionals and companies" },
                { id: "tourists", label: { it: "Turisti", en: "Tourists" }, icon: "🧳", prompt: "tourists visiting the area, also in English" },
            ],
        },
        {
            key: "tone", label: { it: "Tono", en: "Tone" }, icon: "💬", role: "content",
            options: [
                { id: "friendly", label: { it: "Amichevole", en: "Friendly" }, icon: "🤝", prompt: "friendly and warm" },
                { id: "elegant", label: { it: "Elegante", en: "Elegant" }, icon: "🎩", prompt: "elegant and refined" },
                { id: "energetic", label: { it: "Energico", en: "Energetic" }, icon: "⚡", prompt: "energetic and bold" },
                { id: "calm", label: { it: "Calmo", en: "Calm" }, icon: "🧘", prompt: "calm and reassuring" },
                { id: "playful", label: { it: "Giocoso", en: "Playful" }, icon: "🎈", prompt: "playful and light-hearted" },
            ],
        },
        {
            key: "style", label: { it: "Stile", en: "Style" }, icon: "🎨", role: "style",
            options: [
                { id: "minimal", label: { it: "Minimal", en: "Minimal" }, icon: "⬜", prompt: "minimal, lots of white space, one accent colour" },
                { id: "colorful", label: { it: "Colorato", en: "Colourful" }, icon: "🌈", prompt: "colourful and vivid" },
                { id: "dark", label: { it: "Scuro", en: "Dark" }, icon: "🌑", prompt: "dark background with bright accents" },
                { id: "classic", label: { it: "Classico", en: "Classic" }, icon: "📜", prompt: "classic, serif headings and warm neutral colours" },
                { id: "retro", label: { it: "Retrò", en: "Retro" }, icon: "📼", prompt: "retro, inspired by 70s and 80s graphics" },
            ],
        },
        {
            key: "focus", label: { it: "Non deve mancare", en: "Must have" }, icon: "🧱", role: "content",
            options: [
                { id: "contact", label: { it: "Contatti", en: "Contact" }, icon: "✉️", prompt: "a clear way to get in touch" },
                { id: "reviews", label: { it: "Recensioni", en: "Reviews" }, icon: "⭐", prompt: "customer reviews" },
                { id: "gallery", label: { it: "Galleria", en: "Gallery" }, icon: "🖼️", prompt: "a photo gallery" },
                { id: "prices", label: { it: "Prezzi", en: "Prices" }, icon: "💶", prompt: "a price list" },
                { id: "team", label: { it: "Chi siamo", en: "About us" }, icon: "👋", prompt: "an about-us section with the people behind it" },
            ],
        },
    ],
    template: {
        lines: [
            "Create a {type}.",
            "What it is for: {extra}",
            "Audience: {audience}.",
            "Tone of voice: {tone}.",
            "Visual style: {style}.",
            "It must include {focus}.",
            "Everything must be original: invent the names and the copy, never use existing brands.",
        ],
        surpriseLine: "The person rolled the dice and wants to be surprised: add one distinctive idea of your own that fits the audience and the tone, and give the site a name with personality.",
    },
});
