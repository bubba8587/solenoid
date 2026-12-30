// [[A1]] visualGraphCalculator, [[components#The rules]]

import { createNotifier } from "./storeKit";

type ConfirmOptions = {
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** A third answer between the two (Discard, beside Keep and Cancel); `requestChoice` reads it. */
  altLabel?: string;
  /** What Escape and a press outside answer, `cancel` unless given: a question whose cancel overwrites something names
   *  the answer that loses nothing. */
  dismissAs?: ConfirmChoice;
  /** The question comes on its own, maybe while the user types: Enter answers it only from a button they moved to. */
  unprompted?: boolean;
};

type ConfirmChoice = "confirm" | "alt" | "cancel";
type Pending = ConfirmOptions & { resolve: (choice: ConfirmChoice) => void };

let _pending: Pending | null = null;
/** Unprompted questions waiting for the one on screen: they never answer it, and nothing the user asks for answers them. */
let _waiting: Pending[] = [];
const { notify, subscribe } = createNotifier();

export function requestConfirm(opts: ConfirmOptions | string): Promise<boolean> {
  const options: ConfirmOptions = typeof opts === "string" ? { message: opts } : opts;
  return requestChoice({ ...options, altLabel: undefined }).then((c) => c === "confirm");
}

/** A dialog with a third button (`altLabel`): which of the three the user answered. */
export function requestChoice(options: ConfirmOptions): Promise<ConfirmChoice> {
  return new Promise<ConfirmChoice>((resolve) => {
    if (_pending && options.unprompted) { _waiting.push({ ...options, resolve }); return; }
    if (_pending?.unprompted) _waiting.unshift(_pending);
    else _pending?.resolve(_pending.dismissAs ?? "cancel");
    _pending = { ...options, resolve };
    notify();
  });
}

export function answerConfirm(answer: boolean | ConfirmChoice) {
  const p = _pending;
  _pending = _waiting[0] ?? null;
  _waiting = _waiting.slice(1);
  notify();
  p?.resolve(answer === true ? "confirm" : answer === false ? "cancel" : answer);
}

/** Escape, or a press outside the dialog. */
export function dismissConfirm() {
  answerConfirm(_pending?.dismissAs ?? "cancel");
}

export const confirmStore = {
  get: () => _pending,
  subscribe,
};
