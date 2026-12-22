# Solenoid

Solenoid is a visual node-graph calculator and alternative to Excel. It includes current Excel functions alongside relational table operations, first-class units, charts, and Markdown reporting.

![A solar payback graph in Solenoid: collapsed inputs feed a net-savings formula, a column chart crossing zero, the payback count and a break-even date](docs/assets/hero.png)

## Data Type Separation

Solenoid distinguishes Numeric, Text, Date, Complex, and Boolean values and blocks wiring a value into a function that doesn't accept its type. It also enforces dimensionality: single values widen into 1-D lists, lists widen into 2-D tables of a uniform type, and the reverse is blocked.

### Dimensionality

Solenoid sockets encode dimensionality alongside data type. A value can be a Scalar, List (1-D row), Matrix (2-D grid), Frame, or Cube.

A Frame is a data table of named, typed columns with headers. A Cube is a nested table where any cell can hold a scalar, list, Frame, or another Cube, letting you drill into hierarchical data without flattening it.

![A team roster Frame split into typed lists, each reduced to a result, with the Frame also nested into a Cube by one column](docs/assets/types.png)

## Unit Passthrough

The Value Input and Format Controller nodes assign both a display format and a unit to numeric values. Once a value carries a unit (such as USD, radians, or square meters), that unit propagates through every calculation until explicitly converted: 5 meters multiplied by 2 becomes 10 meters.

![Road-trip legs in miles summed, divided by hours into a speed, converted to mph and km, and gallons times a dollar price](docs/assets/units.png)

## Formula Surface

The Expression (one-way) and Equation (two-way) nodes accept formulas in standard Excel syntax. The LAMBDA node defines a reusable formula that you can pass to array helpers like MAP, BYROW, and REDUCE or use inside computed columns.

![An Expression computing a mortgage payment with PMT, and an Equation solving the same relation backwards for the largest loan a budget allows](docs/assets/formulas.png)

## Data Operations

Solenoid includes relational table nodes (Filter, Sort, Join, GROUPBY, PIVOTBY, Append, Unpivot, and more) for workflows that normally require Power Query. These nodes operate on Frames and Cubes directly on the canvas rather than inside formula expressions. A set of optimization nodes (Solver, Assignment, Shortest Path, Staffing) covers problems that normally need Excel's Solver add-in.

![An Orders table grouped by rep, sorted and charted as a leaderboard, and pivoted into a region by product table](docs/assets/table-verbs.png)

## Form Input and Records

The Frame Input node supports custom form layouts for entering and browsing records with checkboxes and date pickers. The Record node renders rows as a detail view, gallery, board, or list that you can embed in reports and dashboards.

![A reading list Frame in Form view, light theme, beside the same records in Cards view, dark theme](docs/assets/records.png)

## Document Surface

- The Note node is a free-floating Markdown card on the canvas. Add a YAML frontmatter block at the top to expose each key as a typed output socket.
- The Report node renders a Markdown document using Knap, Obsidian's template language. Each `{{ name }}` tag creates an input socket and embeds the wired value (a number, list, table, or chart) inline. Wire a table into the Records input to generate one page per row.
- On the desktop app, point Solenoid at an Obsidian vault folder to import and write notes directly, read a folder of notes as one table, and pull tasks from the TaskNotes plugin. The web version includes a demo vault so you can try these nodes without a local vault.
- The Dashboard node arranges charts, tables, and figures on a board. The Controls and Timeline nodes add filters and choices that work both there and on the canvas.
- The HTML Page node fills your own HTML and CSS file with values, charts, and tables from the graph.
- Solenoid supports [interoperability](https://interoperable.md/).

![A Report's Knap template beside its rendered page, with the ledger table and the bookings chart inline](docs/assets/report.png)

![A folder of Obsidian daily notes read as a table, sorted, averaged over seven days and charted](docs/assets/obsidian.png)

## Try it

![The same Solenoid graph on a desktop under six looks (dark, light, Orchard, Blueprint, Neon, Dawn and Dusk), on a tablet and on a phone](docs/assets/everywhere.png)

[solenoid-ngc.com](https://solenoid-ngc.com) runs in your browser on desktop and mobile. For smoother panning and zooming on large graphs in Chrome 157+, you can switch to the HTML-in-Canvas GPU renderer in Settings.

## Unsupported Features

- Accounts, cloud sync, multiplayer editing
- Conditional Formatting rules in tables (data bars and color scales are supported)

## Desktop

The desktop app (Windows and Linux) runs the same Rust engine as the web build, compiled to WebAssembly, and adds direct access to local files (CSV, Parquet, Excel workbooks) and Obsidian vaults.

## From source

The **web build** needs only [Node](https://nodejs.org) 20+, no Rust:

```
npm install
npm run dev          # http://localhost:1420, hot reload
```

The **desktop build** additionally needs the [Rust toolchain](https://rustup.rs) and
Tauri's platform prerequisites; see
[tauri.app/start/prerequisites](https://tauri.app/start/prerequisites/). On Windows: the
WebView2 runtime (preinstalled on Windows 11) and the MSVC C++ build tools. On Linux:
WebKitGTK 4.1 and the build packages listed on that page for your distro.

```
npm run tauri dev    # runs the desktop window live (starts the frontend itself)
npm run tauri build  # production build → src-tauri/target/release/
```

On Windows, `tauri build` outputs a portable `solenoid.exe` and an installer under
`target/release/`. On Linux, it builds the `solenoid` binary along with AppImage, `.deb`, and `.rpm` packages; GitHub releases publish the `.deb`.
Add `-- --no-bundle` to build only the binary.

## License

MIT, see [LICENSE](LICENSE). The node canvas is built on [React Flow](https://reactflow.dev) by [xyflow](https://xyflow.com); the graph engine runs on `netcore-rs` (a Rust dataflow engine inspired by [Rete.js](https://retejs.org)). Full third-party credits are in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

