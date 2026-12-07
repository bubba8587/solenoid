<!-- [[components#The design system]] (DESIGN.md § Voice), [[C68]] knapIsTheDocumentSyntax -->
# Knap

Knap is the template syntax for **Report** and **Note** bodies. Plain text is markdown, and tags insert live values from connected sockets.

## Syntax

| Tag | Meaning |
|---|---|
| `{{ name }}` | Embed connected value in its display form |
| `{{ expr \| filter }}` | Transform raw data with a filter (`number_format:2`, `date:"D MMM YYYY"`, `join:", "`) |
| `{% if x %} … {% elseif y %} … {% else %} … {% endif %}` | Conditional section |
| `{% for row in table %} … {% endfor %}` | Loop over a Frame's rows (`loop` tracks the index; `row.Col` reads a cell) |
| `{% set n = expr %}` | Bind a local variable |
| `{# comment #}` | Omitted from output (single- or multi-line) |
| `{{ "{" }}{ x }}` | Print a literal `{{ x }}` (no raw block or backslash escape) |

All supported filters are listed in the Report editor's filter list.

## Display values vs raw data

Each root name in a `{{ name }}` tag creates an input socket on the **Report**. Connecting a **Note** to **Template** uses its tags as Report inputs and its YAML frontmatter as defaults for any disconnected inputs.

- **Bare `{{ name }}`** embeds the connected value as shown on the canvas: a formatted number, a table, a chart, a KaTeX-typeset LAMBDA, or a Note.
- **Expressions, filters, and loops** read the raw data instead: `{{ total }}` embeds the formatted number while `{{ total | round }}` and `{% if total > 0 %}` use the numeric value; `{{ table }}` embeds the table while `{% for row in table %}` iterates over its rows.
- Unknown names render empty. Objects without a dedicated display form render as JSON.

## Mail merge

Connect a Frame or Cube to **Records** to generate one page per row:

- Each page has `record` (that row's column-to-value map) and `index` (1-based) in scope alongside the Report's other inputs.
- **Page name** accepts Knap tags such as `{{ record.Name }}`, defaulting to the 1-based index when blank.
- Exporting a merge writes one note per page.
- Merges cap at **500 pages** (larger merges display a `"500 of N"` indicator).

## Gotchas

- **No filters inside conditions.** Bind first: `{% set n = rows | length %}{% if n > 0 %}`.
- **Descending `sort` needs a tuple:** `sort:("Paid", "desc")`. Writing `sort:"Paid,desc"` treats the comma string as one property name and silently leaves order unchanged.
- **`slice` down to 1 item returns text, not a row.** Keep two or more items, or use `first`, `last`, or `nth`.
- **`reverse`, `unique`, and arrow-form `map` serialize to JSON text** when stored with `{% set %}` (so `x[0]` reads `"["`). Iterate them directly in `{% for %}` or use property shorthand (`map:Name`).
- **Quote keyword filter arguments:** `list:"numbered"`, not `list:numbered`.
- **No whitespace trimming (`{{- x -}}`) and no `{% raw %}` block.** Knap also evaluates tags inside markdown code spans and fences, so use `{{ "{" }}{ x }}` for literal tags.
- **`date` expects text.** Date sockets pass ISO text automatically; plain numbers are not interpreted as serials or Unix timestamps.
