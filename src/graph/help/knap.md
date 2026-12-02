<!-- [[components#The design system]] (DESIGN.md § Voice), [[C68]] knapIsTheDocumentSyntax -->
# Knap

Knap is the template language for **Report** and **Note** bodies. Plain text is markdown, and tags fill in live values: `{{ name }}` outputs a value, `{% if %}` gates a section, and `{% for %}` repeats one. Because Knap matches Obsidian's template syntax, Reports round-trip to an Obsidian vault as standard markdown notes.

## Tags and display values

A **Report** has two main inputs. **Template** holds the markdown source, and each root name in a `{{ name }}` tag creates an input socket of that name. A connected **Note** can supply the template instead: its tags become Report inputs, and its frontmatter supplies defaults for any inputs left disconnected.

A bare `{{ name }}` embeds the connected value as it appears on the canvas: a formatted number, a table, a chart, a typeset formula, or a full Note. Using the name inside an expression or filter accesses the raw data instead: `{{ total }}` embeds the formatted number while `{{ total | round }}` and `{% if total > 0 %}` use the numeric value; `{{ table }}` embeds the table while `{% for row in table %}` iterates over its rows.

## Blocks and filters

- `{% if x %}` … `{% elseif y %}` … `{% else %}` … `{% endif %}` conditionally includes a section.
- `{% for row in table %}` … `{% endfor %}` loops over a Frame's rows. Inside the loop, `loop` tracks the iteration index and `row` maps each column name to its cell value.
- `{% set n = rows | length %}` binds a local variable for later in the template.
- `{# … #}` writes a single- or multi-line comment that is omitted from output.
- Filters format or transform values: `{{ paid | number_format:2 }}`, `{{ when | date:"D MMM YYYY" }}`, `{{ names | join:", " }}`. The Report overlay lists all supported filters.

Unknown names render empty. Objects without a dedicated display form render as JSON.

## Mail merge

Connect a Frame or Cube to **Records** to turn a Report into a mail merge with one page per row. Each page has `record` (that row's column-to-value map) and `index` (1-based) in scope alongside the other inputs. **Page name** accepts template tags such as `{{ record.Name }}`, defaulting to the 1-based index when blank. Exporting a merge writes one note per page. Up to 500 pages are rendered; larger merges display a `"500 of N"` indicator.

## Printing a literal tag

Knap has no raw block and no backslash escape. To output a literal `{{ x }}`, write `{{ "{" }}{ x }}`.

## Known limits

Limitations of the template engine:

- Filters cannot appear directly inside a condition. Bind them first: `{% set n = rows | length %}{% if n > 0 %}`.
- `slice` down to a single item returns text instead of a row. Keep two or more items, or use `first`, `last`, or `nth`.
- Descending sorts require a tuple argument: `sort:("Paid", "desc")`. Passing `sort:"Paid,desc"` treats the comma string as a single property name and leaves row order unchanged.
- Keyword filter arguments must be quoted: `list:"numbered"`, not `list:numbered`.
- Whitespace trimming tags (`{{- x -}}`) are not supported.
- The `date` filter parses text; Date sockets pass ISO text automatically, while plain numbers do not work with `date`.
