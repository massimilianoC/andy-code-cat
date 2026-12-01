# Template skills — Layer S manuals

Short Markdown manuals of craft guidance that the generation prompt carries for a given preset
(Layer S). They tell the model what good output of that kind contains; they run nothing, store
nothing and never override the platform rules, the viewport mode or the response format.

| Path | Purpose |
| --- | --- |
| `by-template/<presetId>/*.md` | **Runtime source.** Every `.md` in the active preset's folder (except `README.md`), sorted by file name, is injected; the folder name must match `ProjectPreset.id`. The table of folders is in `by-template/README.md`. |
| `EXTERNAL_SKILL_SELECTION_2026-07-08.md` | The external sources (MIT) the manuals were distilled from, with attribution. |

- Code: `apps/api/src/application/llm/templateSkillsLayer.ts` (resolver),
  `ResolvePromptExecution.ts` (wiring); tests in `templateSkillsLayer.test.ts`.
- Configuration: `LLM_TEMPLATE_SKILLS_ENABLED` (default `true`), `LLM_TEMPLATE_SKILLS_ROOT`
  (default this folder), `LLM_TEMPLATE_SKILLS_MAX_CHARS` (default 12,000 per request; manuals over
  the budget are listed as omitted). The deploy stack mounts this folder read-only into the API and
  the worker.
- Policy and implementation: `docs/specs/TEMPLATE_SKILLS_LAYER_S_POLICY.md`,
  `docs/specs/TEMPLATE_SKILLS_LAYER_S_IMPLEMENTATION.md`.

## Changing a manual

A manual changes every generation of its presets, so treat an edit like a prompt change: keep it
short and declarative, in English, with no secrets, provider names or backend behaviour; a manual
shared by several presets is a copy in each folder, so change every copy; check the prompt preview
snapshots (`llmPromptPreview`, `llmChatPreview`) and note the change in the release notes.
