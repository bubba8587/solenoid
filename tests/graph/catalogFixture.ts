// [[B16]] oneFormulaSurface, [[add-menu#Building the catalog]]
import { buildCatalog } from "../../src/graph/catalogUtils";
import { flattenLeaves, type LeafWithContext } from "../../src/graph/catalogSearch";
import { initPackFormulas } from "../../src/graph/formulaExtensions";
import type { CatalogEntry } from "../../src/graph/AddNodeMenu";

let initialized = false;
const trees = new Map<boolean, CatalogEntry[]>();
const leafLists = new Map<boolean, LeafWithContext[]>();

export function cachedCatalog(activeOnly: boolean): CatalogEntry[] {
  if (!initialized) {
    initPackFormulas();
    initialized = true;
  }
  let tree = trees.get(activeOnly);
  if (!tree) {
    tree = buildCatalog(activeOnly);
    trees.set(activeOnly, tree);
  }
  return tree;
}

export function cachedLeaves(activeOnly: boolean): LeafWithContext[] {
  let leaves = leafLists.get(activeOnly);
  if (!leaves) {
    leaves = flattenLeaves(cachedCatalog(activeOnly));
    leafLists.set(activeOnly, leaves);
  }
  return leaves;
}
