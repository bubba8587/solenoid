// [[B28]] wysiwygValues
// What parts a file's cells: the person says, the reader never guesses ([[frame-model#Reading CSV text]]).

export const DELIMITERS = { comma: ",", tab: "\t", semicolon: ";", space: " ", pipe: "|" } as const;
export type CsvDelimiter = keyof typeof DELIMITERS;

export const DELIMITER_OPTIONS: ReadonlyArray<{ value: CsvDelimiter; label: string }> = [
  { value: "comma", label: "Comma" },
  { value: "tab", label: "Tab" },
  { value: "semicolon", label: "Semicolon" },
  { value: "space", label: "Space" },
  { value: "pipe", label: "Pipe |" },
];

export const isCsvDelimiter = (v: unknown): v is CsvDelimiter => DELIMITER_OPTIONS.some((o) => o.value === v);

/** A header that still holds another delimiter after the split on commas: what the card says about it, or null. */
export function delimiterHint(header: string | undefined, delimiter: CsvDelimiter): string | null {
  if (delimiter !== "comma" || header === undefined) return null;
  const found = ([["\t", "tabs"], [";", "semicolons"], ["|", "pipes"]] as const).find(([c]) => header.includes(c));
  return found ? `The header has ${found[1]} in it. If they separate the columns, set Delimiter under Options` : null;
}
