// [[A1]] visualGraphCalculator, [[save-format#A save loses nothing quietly]]
// `navigator.clipboard` is undefined outside a secure context and can reject, so this falls back to execCommand;
// true only when something actually copied.
export async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* the execCommand path below */ }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

const QUOTED = /"([^"]*(?:""[^"]*)*)"(?=[\t\n]|$)/y, PLAIN = /[^\t\n]*/y;

/** Cells copied from a spreadsheet: a line per row, a tab between cells. A cell holding a tab, line break or quote comes quoted; a comma splits nothing. */
export function clipboardCells(text: string): string[][] {
  const t = text.replace(/\r\n?/g, "\n");
  const rows: string[][] = [[]];
  let i = 0;
  while (i <= t.length) {
    // A quote opens a cell only when its closing quote ends one; else it is the cell's own text.
    QUOTED.lastIndex = PLAIN.lastIndex = i;
    const quoted = t[i] === '"' ? QUOTED.exec(t) : null;
    const plain = quoted ? null : PLAIN.exec(t)![0];
    rows[rows.length - 1].push(quoted ? quoted[1].replace(/""/g, '"') : plain!);
    i += quoted ? quoted[0].length : plain!.length;
    if (t[i] === "\n") { if (i + 1 >= t.length) break; rows.push([]); }
    i++;
  }
  return rows;
}
