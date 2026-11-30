# form-ux-validation

Applies to: `presetIds: form`, `tags: wizard, contact, lead`

Use this skill when generating forms, lead capture flows, onboarding questionnaires, or
multi-step wizards.

## Goal

The artifact must feel like a guided data collection flow that really delivers: the form is a
platform form (Layer V slot and `serviceManifest`), and the platform runtime renders the fields,
the steps, the validation, the submit and the success state. This skill is about choosing what
to ask and how to say it.

## Content Choices

- Intro explaining purpose, expected time, and benefit.
- 2-4 logical steps with no more than 3-5 fields per step, when the purpose needs more than one step.
- The smallest set of fields that fulfils the stated purpose; clear labels and sensible autocomplete hints.
- Short step descriptions and a success message with next steps and response time.

## Platform runtime craft

Layer V is the sole authority for slot markup and the `serviceManifest` protocol; do not restate
or alter that structural contract here. Never write submit handlers, JavaScript validation,
step navigation for the form, or a simulated success message: the platform runtime does them.

## Accessibility Rules

- Labels must be meaningful on their own and say what is required.
- Field help and error wording must be readable and specific.

## Avoid

- One long generic contact form.
- Fields the purpose does not need.
- A second, hand-made form next to the platform form.

## Acceptance Checks

- Every field of the flow is declared in the `serviceManifest`.
- The page contains no `<form>` other than the platform slot.
