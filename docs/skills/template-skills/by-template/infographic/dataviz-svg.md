# dataviz-svg

Use this skill when the page shows charts, KPIs or visual analytics. Charts are drawn with inline
SVG and CSS from data written in artifacts.js — no chart library.

## Chart Selection

- Bars (horizontal or vertical `<rect>` elements) for category comparison.
- A line (`<polyline>` or `<path>`) for trends over an ordered sequence.
- A ring (`<circle>` with `stroke-dasharray`) only for one part-to-whole value; never a pie with many slices.
- A table or KPI cards when exact values matter more than the pattern.

## Building the chart

- Keep the data in one array in artifacts.js and render every chart from it with a small function
  (scale values to the viewBox, draw the marks, write the labels as `<text>`).
- Use a `viewBox` and `width: 100%` so the chart scales with its container; no fixed pixel sizes.
- Draw axes, ticks and value labels as SVG text; keep at most one series per chart unless the
  comparison needs two.
- Put a visible table or list of the same values next to the chart when space allows.

## Data Honesty

- Label axes and units.
- Start bar scales at zero; avoid misleading truncation.
- Do not invent data when the request or dataset does not provide it; label illustrative data as sample data.

## Accessibility

- `role="img"` and an `aria-label` (or `<title>`) on every chart SVG, describing what it shows.
- A short textual takeaway beside each chart.
- Colour plus labels, never colour alone.

## Avoid

- Chart-only dashboards with no explanation.
- Tiny legends, illegible axes, or overloaded multi-series charts.
- Decorative charts that do not answer a question.
- Fetching external datasets at runtime unless the service manifest provides them.
