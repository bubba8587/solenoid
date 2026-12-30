// [[B13]] aiInScope, [[mcp-server#Reading a graph]]
// The short graph form shared by shot-graph.mjs and site-shots.mjs: nodes need only id, type and init; a Frame
// Input takes `frame: [{ name, cells, type?, expr? }]`; cables are "src.output -> dst.input" strings; a node
// without x/y is placed by its depth in the cable graph. A saved graph passes through unchanged.
const inferType = (cells) => {
  const filled = cells.filter((c) => c !== "" && c != null);
  if (filled.length && filled.every((c) => !Number.isNaN(Number(c)))) return "number";
  if (filled.length && filled.every((c) => /^(true|false)$/i.test(String(c)))) return "logical";
  return "string";
};

export function expand(raw) {
  const g = raw.graph ?? raw;
  const nodes = g.nodes.map((n) => {
    const { frame, lambdaKeys, ...rest } = n;
    const init = { ...(rest.init ?? {}) };
    if (frame) {
      init.frameText = JSON.stringify(frame.map((c) => {
        // A blank cell stays blank (null, as a saved table keeps it), never the text "null".
        const cells = (c.cells ?? []).map((v) => (v == null ? null : String(v)));
        return { name: c.name, type: c.type ?? (c.expr ? "number" : inferType(cells)), cells, ...(c.unit ? { unit: c.unit } : {}), ...(c.expr ? { expr: c.expr } : {}) };
      }));
    }
    if (lambdaKeys) init.lambdaKeys = lambdaKeys;
    return { ...rest, init };
  });
  // A cable is "src.output -> dst.input" under either key, or a full connection object.
  const connections = [...(g.connections ?? []), ...(g.cables ?? [])].map((s) => {
    if (typeof s !== "string") return s;
    const m = /^\s*([^.\s]+)\.(\S+)\s*->\s*([^.\s]+)\.(.+?)\s*$/.exec(s);
    if (!m) throw new Error(`bad cable "${s}", want "src.output -> dst.input"`);
    return { source: m[1], sourceOutput: m[2], target: m[3], targetInput: m[4] };
  });
  const ids = new Set(nodes.map((n) => n.id));
  for (const c of connections) {
    for (const end of [c.source, c.target]) if (!ids.has(end)) throw new Error(`cable ${c.source}.${c.sourceOutput} -> ${c.target}.${c.targetInput} names no node "${end}"`);
  }
  const depth = new Map(nodes.map((n) => [n.id, 0]));
  for (let pass = 0; pass < nodes.length; pass++) {
    for (const c of connections) depth.set(c.target, Math.max(depth.get(c.target) ?? 0, (depth.get(c.source) ?? 0) + 1));
  }
  const perCol = new Map();
  for (const n of nodes) {
    if (n.x != null && n.y != null) continue;
    const d = depth.get(n.id) ?? 0;
    const row = perCol.get(d) ?? 0;
    perCol.set(d, row + 1);
    n.x = d * 460;
    n.y = row * 360;
  }
  return { ...g, v: g.v ?? 2, nodes, connections };
}
