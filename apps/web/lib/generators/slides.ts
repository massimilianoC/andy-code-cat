import { generatorConfigSchema, type GeneratorConfig } from "@andy-code-cat/contracts";

/**
 * The "Presentazioni" generator of the library (docs/specs/KIOSK_MODE.md §12.7): topic, audience,
 * length and style, with the format row choosing between the two deck presets (`slideshow`, a
 * working deck; `keynote`, a stage deck). Data only: the engine in packages/contracts turns a
 * selection into the prompt of an ordinary Vibe run, pinned to the preset of the format row.
 */
export const SLIDES_GENERATOR: GeneratorConfig = generatorConfigSchema.parse({
    id: "slides-default",
    version: 1,
    kind: "slides",
    icon: "📊",
    copy: {
        title: { it: "Nuova presentazione", en: "New presentation" },
        briefPlaceholder: { it: "Di cosa parla e a chi la presenti?", en: "What is it about and who will see it?" },
        featuresTitle: { it: "Scegli le caratteristiche della tua presentazione", en: "Choose your presentation's features" },
        cta: { it: "Crea la presentazione", en: "Create the presentation" },
    },
    wheels: [
        {
            key: "format", label: { it: "Formato", en: "Format" }, icon: "🖥️", role: "format",
            options: [
                { id: "slideshow", label: { it: "Presentazione", en: "Slideshow" }, icon: "📊", presetId: "slideshow", prompt: "slide deck for a meeting, a lesson or a pitch, with clear arguments, data and next steps" },
                { id: "keynote", label: { it: "Keynote", en: "Keynote" }, icon: "🎤", presetId: "keynote", prompt: "keynote for a stage or a launch, driven by visual impact, with few words per slide" },
            ],
        },
        {
            key: "topic", label: { it: "Argomento", en: "Topic" }, icon: "💡", role: "content",
            options: [
                { id: "lesson", label: { it: "Lezione", en: "Lesson" }, icon: "🎓", prompt: "a lesson that explains one subject step by step" },
                { id: "launch", label: { it: "Lancio", en: "Launch" }, icon: "🚀", prompt: "the launch of a new product or service" },
                { id: "report", label: { it: "Resoconto", en: "Report" }, icon: "📈", prompt: "the results of a project, with numbers and lessons learned" },
                { id: "training", label: { it: "Formazione", en: "Training" }, icon: "🧑‍🏫", prompt: "a training session that teaches a team a new way of working" },
                { id: "story", label: { it: "Racconto", en: "Story" }, icon: "📖", prompt: "the story of an event, a trip or a journey" },
            ],
        },
        {
            key: "audience", label: { it: "Pubblico", en: "Audience" }, icon: "👥", role: "content",
            options: [
                { id: "students", label: { it: "Studenti", en: "Students" }, icon: "🎒", prompt: "students, curious but easily distracted" },
                { id: "colleagues", label: { it: "Colleghi", en: "Colleagues" }, icon: "💼", prompt: "colleagues who know the context and want the essentials" },
                { id: "customers", label: { it: "Clienti", en: "Customers" }, icon: "🛍️", prompt: "customers who need to understand the value quickly" },
                { id: "investors", label: { it: "Investitori", en: "Investors" }, icon: "💶", prompt: "investors who look for the problem, the market and the numbers" },
                { id: "public", label: { it: "Pubblico generale", en: "General public" }, icon: "🌍", prompt: "a general audience with no prior knowledge" },
            ],
        },
        {
            key: "length", label: { it: "Durata", en: "Length" }, icon: "⏱️", role: "content",
            options: [
                { id: "short", label: { it: "5 minuti", en: "5 minutes" }, icon: "⚡", prompt: "about 5 slides, a five-minute talk" },
                { id: "medium", label: { it: "15 minuti", en: "15 minutes" }, icon: "☕", prompt: "about 10 slides, a fifteen-minute talk" },
                { id: "long", label: { it: "Mezz'ora", en: "Half an hour" }, icon: "🕰️", prompt: "about 20 slides, a full lesson or meeting" },
            ],
        },
        {
            key: "style", label: { it: "Stile", en: "Style" }, icon: "🎨", role: "style",
            options: [
                { id: "minimal", label: { it: "Minimal", en: "Minimal" }, icon: "⬜", prompt: "minimal, lots of white space, one accent colour" },
                { id: "bold", label: { it: "Deciso", en: "Bold" }, icon: "🔶", prompt: "bold, large type and strong contrasts" },
                { id: "corporate", label: { it: "Aziendale", en: "Corporate" }, icon: "🏢", prompt: "corporate, sober colours and tidy charts" },
                { id: "playful", label: { it: "Giocoso", en: "Playful" }, icon: "🎈", prompt: "playful, bright colours and friendly illustrations" },
                { id: "dark", label: { it: "Scuro", en: "Dark" }, icon: "🌑", prompt: "dark background with bright accents" },
            ],
        },
    ],
    template: {
        lines: [
            "Create a {format}.",
            "Topic: {topic}.",
            "What it is about: {extra}",
            "Audience: {audience}.",
            "Length: {length}.",
            "Visual style: {style}.",
            "Everything must be original: invent the examples, the figures and the copy, never use existing brands.",
        ],
        surpriseLine: "The person rolled the dice and wants to be surprised: choose an unexpected angle on the topic that suits the audience, and give the presentation a title with personality.",
    },
});
