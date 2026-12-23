// [[D99]] rustIsSpec
import type { FrameColumn, FrameValue } from "../../src/graph/frame";

/** The column of that name, for a test to read a card's Frame by. */
export const getColumn = (f: FrameValue, name: string): FrameColumn | null => f.columns.find((c) => c.name === name) ?? null;
