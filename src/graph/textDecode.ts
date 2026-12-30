// [[B18]] safeToShare, [[engineering#Untrusted content]]
// A file's or a response's bytes as text, whatever encoding wrote them ([[frame-model#Reading CSV text]]).

const decode = (bytes: Uint8Array, label: string) => new TextDecoder(label).decode(bytes);

/** UTF-16 without its mark: text mostly of ASCII letters is zero in every other byte. */
function unmarkedUtf16(bytes: Uint8Array): "utf-16le" | "utf-16be" | null {
  const n = Math.min(bytes.length, 1024) & ~1;
  if (n < 4) return null;
  let even = 0, odd = 0;
  for (let i = 0; i < n; i += 2) { if (bytes[i] === 0) even++; if (bytes[i + 1] === 0) odd++; }
  const most = n * 0.4;
  return odd > most && even === 0 ? "utf-16le" : even > most && odd === 0 ? "utf-16be" : null;
}

/** The bytes as text: by their mark, else the `charset` a server names, else UTF-8, else Windows-1252, which is what
 *  Excel's plain CSV is written in on a Western Windows machine. UTF-8 with a few bad bytes stays UTF-8. */
export function decodeText(bytes: Uint8Array, charset?: string): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return decode(bytes, "utf-16le");
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return decode(bytes, "utf-16be");
  const wide = unmarkedUtf16(bytes);
  if (wide) return decode(bytes, wide);
  if (charset && !/^utf-?8$/i.test(charset)) {
    try { return decode(bytes, charset); } catch { /* a name no decoder knows: read as if none was given */ }
  }
  const text = decode(bytes, "utf-8");
  const bad = text.match(/\ufffd/g)?.length ?? 0;
  if (bad === 0) return text;
  const good = text.match(/[^\x00-\x7f\ufffd]/g)?.length ?? 0;
  return good > bad ? text : decode(bytes, "windows-1252");
}

/** The charset a Content-Type names. */
export const charsetOf = (contentType: string | null | undefined): string | undefined =>
  /charset\s*=\s*"?([^\s;"]+)/i.exec(contentType ?? "")?.[1];
