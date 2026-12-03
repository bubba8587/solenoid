// [[A1]] visualGraphCalculator, [[B16]] oneFormulaSurface
import { createNotifier } from "./storeKit";
import { registerNodeForget, registerNodeForgetAll } from "./nodeStoreRegistry";
import { NAME_RE, typePrefix, nextAvailableName, counterCheckpoint } from "./nodeNaming";

const _names = new Map<string, string>();
const _scopes = new Map<string, string>();
const _idsByScope = new Map<string, Map<string, string>>();
const _countersByScope = new Map<string, Map<string, number>>();
const { notify, subscribe } = createNotifier();

function idsFor(scope: string): Map<string, string> {
  let m = _idsByScope.get(scope);
  if (!m) { m = new Map(); _idsByScope.set(scope, m); }
  return m;
}

function countersFor(scope: string): Map<string, number> {
  let m = _countersByScope.get(scope);
  if (!m) { m = new Map(); _countersByScope.set(scope, m); }
  return m;
}

function bumpCounter(name: string, scope: string): void {
  const chk = counterCheckpoint(name);
  if (!chk) return;
  const counters = countersFor(scope);
  const cur = counters.get(chk.prefix) ?? 1;
  if (chk.next > cur) counters.set(chk.prefix, chk.next);
}

function generate(prefix: string, scope: string): string {
  const ids = idsFor(scope);
  const counters = countersFor(scope);
  const { name, next } = nextAvailableName(prefix, (n) => ids.has(n), counters.get(prefix) ?? 1);
  counters.set(prefix, next);
  return name;
}

export const nodeNameStore = {
  get: (id: string): string | undefined => _names.get(id),
  scopeOf: (id: string): string => _scopes.get(id) ?? "",
  byName: (name: string, scope = ""): string | undefined =>
    (scope ? _idsByScope.get(scope)?.get(name) : undefined) ?? _idsByScope.get("")?.get(name),

  ensure(id: string, ctorName: string, scope?: string): string {
    const existing = _names.get(id);
    if (existing) return existing;
    const sc = scope ?? _scopes.get(id) ?? "";
    const name = generate(typePrefix(ctorName), sc);
    _names.set(id, name);
    _scopes.set(id, sc);
    idsFor(sc).set(name, id);
    notify();
    return name;
  },

  claim(id: string, name: string | undefined, fallbackCtorName: string, scope?: string): string {
    const sc = scope ?? _scopes.get(id) ?? "";
    const ids = idsFor(sc);
    if (typeof name === "string" && NAME_RE.test(name) && (!ids.has(name) || ids.get(name) === id)) {
      const old = _names.get(id);
      const oldScope = _scopes.get(id) ?? "";
      if (old) _idsByScope.get(oldScope)?.delete(old);
      _names.set(id, name);
      _scopes.set(id, sc);
      ids.set(name, id);
      bumpCounter(name, sc);
      notify();
      return name;
    }
    return this.ensure(id, fallbackCtorName, sc);
  },

  rename(id: string, newName: string): { ok: true } | { ok: false; reason: string } {
    if (!NAME_RE.test(newName)) {
      return { ok: false, reason: "Name must start with a letter or underscore and contain only letters, digits, or underscores." };
    }
    const sc = _scopes.get(id) ?? "";
    const ids = idsFor(sc);
    const owner = ids.get(newName);
    if (owner && owner !== id) return { ok: false, reason: `"${newName}" is already in use.` };
    const old = _names.get(id);
    if (old === newName) return { ok: true };
    if (old) ids.delete(old);
    _names.set(id, newName);
    ids.set(newName, id);
    bumpCounter(newName, sc);
    notify();
    return { ok: true };
  },

  forget(id: string): void {
    const name = _names.get(id);
    const sc = _scopes.get(id) ?? "";
    _scopes.delete(id);
    if (!name) return;
    _names.delete(id);
    _idsByScope.get(sc)?.delete(name);
    notify();
  },

  clear(): void {
    if (_names.size === 0 && _countersByScope.size === 0) return;
    _names.clear();
    _scopes.clear();
    _idsByScope.clear();
    _countersByScope.clear();
    notify();
  },

  subscribe,
};

registerNodeForget(nodeNameStore.forget);
registerNodeForgetAll(() => nodeNameStore.clear());
