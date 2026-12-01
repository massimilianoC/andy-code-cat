# Template Skills Layer S Policy

> Status: in force. Layer S is implemented and enabled by default (`LLM_TEMPLATE_SKILLS_ENABLED`).  
> Related: `TEMPLATE_SKILLS_LAYER_S_IMPLEMENTATION.md`

Layer S is the template-skill layer. It injects curated Markdown manuals after Layer B
(`preset-format`) and before style/context layers. Its purpose is to improve artifact quality for a
specific output type without bloating universal rules.

## Ownership

Layer S is owned by the preset/template quality track.

Allowed content:

- format-specific craft guidance;
- interaction patterns;
- visual direction;
- UX quality checks;
- implementation idioms for approved frontend libraries;
- concise review gates for the selected template.

Forbidden content:

- secrets, credentials, API keys, tokens;
- tenant/user/project data;
- backend service credentials or database policies;
- global platform rules already owned by Layer A;
- JSON response schema or reasoning-budget rules already owned by Layer E/Budget;
- contradictory viewport/layout framing already owned by Layer B;
- raw third-party manuals copied wholesale into runtime prompts.

## Filesystem Source Of Truth

```text
docs/skills/template-skills/by-template/<presetId>/*.md   # the only source, one folder per preset id
```

Runtime reads Markdown bodies from `by-template/<presetId>/*.md`. The folder name is the unique
template identifier and must exactly match `ProjectPreset.id`; the table of folders and manuals is
`by-template/README.md`. A manual used by several presets is a copy in each folder (keep the copies
identical). Raw external material is never stored in the repository.

## Selection Policy

For each preset:

- inject 2-5 skills maximum;
- prefer one structural/craft skill plus one style skill plus one validation/review skill;
- avoid injecting multiple competing style directions unless the user explicitly asks for a hybrid;
- drop hidden presets from UI selection, but keep their skill mappings valid for internal testing;
- keep `neutral` minimal so it remains a safe fallback.

Current product stance:

- `landing` and `website` are intentionally style-forward and should receive the strongest visual,
  brand, and anti-generic skills.
- `form`, `data-dashboard`, and `infographic` should receive interface craft and clarity skills,
  but not excessive art direction that harms usability.
- game presets should prioritize interaction, game feel, playability, and smoke-test patterns.
- print/presentation presets should prioritize identity, hierarchy, and export/screenshot quality.

## Quality Bar

A Layer S change is acceptable only if it improves at least one of:

- first-screen distinctiveness;
- conversion clarity;
- product/interface usability;
- artifact completeness;
- interaction reliability;
- visual hierarchy;
- accessibility;
- prompt-preview explainability.

A Layer S change is not acceptable if it:

- makes prompts much longer without visible artifact improvement;
- creates repeated instructions already present in another layer;
- causes the model to over-style utility templates;
- reduces factual grounding from attached documents;
- makes JSON parse failures or truncation more likely.

## Validation Workflow

For every skill-map change:

1. Verify every runtime folder name under `by-template/` matches a real `ProjectPreset.id`.
2. Verify the copies of a shared manual are identical and `by-template/README.md` lists them.
3. Run prompt-preview for at least one changed template.
4. Compare Layer S char count against `LLM_TEMPLATE_SKILLS_MAX_CHARS`.
5. Generate at least one artifact before/after for a representative prompt.
6. Record observed quality changes and regressions in the relevant roadmap or report.

## Impact Evaluation

Use a small rubric before promoting Layer S from experiment to default:

| Dimension | Question | Target |
| --- | --- | --- |
| Distinctiveness | Does the output stop looking like a generic AI template? | Clear improvement |
| Fit | Does the skill match the selected preset? | No contradictions |
| Completeness | Are interactions/content more finished? | Equal or better |
| Parse safety | Does JSON remain valid and within budget? | No regression |
| Layer hygiene | Is the rule family owned by Layer S and not duplicated elsewhere? | Clean |
| User control | Can an operator remove/edit the skill quickly? | Yes, one file edit |

Recommended test prompts:

- `landing`: "Create a landing page for an AI photo studio for boutique hotels."
- `website`: "Create a modern website for a design engineering consultancy with services and case studies."
- `form`: "Create a multi-step onboarding form for a SaaS analytics product."
- `videogame`: "Create a one-button arcade game about avoiding falling satellites."
- `data-dashboard`: "Create a dashboard from this sales dataset with KPIs, filters and insights."

## Rollback

Filesystem rollback is intentionally simple:

1. Remove the file from `by-template/<preset-id>/` (git history keeps it).
2. Update `by-template/README.md`.

No database migration or seed rollback is required in the filesystem-first phase.
