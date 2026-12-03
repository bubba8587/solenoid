// [[B16]] oneFormulaSurface, [[addressable-model#Names and ids]]
import { describe, it, expect, beforeEach } from "vitest";
import { nodeNameStore } from "../../src/graph/nodeNameStore";

describe("nodeNameStore.claim", () => {
  beforeEach(() => nodeNameStore.clear());

  it("releases the id's old name when it claims a new one", () => {
    nodeNameStore.claim("n1", "Alpha", "ValueInputNode");
    expect(nodeNameStore.claim("n1", "Beta", "ValueInputNode")).toBe("Beta");
    expect(nodeNameStore.byName("Alpha")).toBeUndefined();
    expect(nodeNameStore.byName("Beta")).toBe("n1");
    expect(nodeNameStore.claim("n2", "Alpha", "ValueInputNode")).toBe("Alpha");
  });

  it("keeps the id's name when the claim is taken or invalid", () => {
    nodeNameStore.claim("n1", "Alpha", "ValueInputNode");
    nodeNameStore.claim("n2", "Beta", "ValueInputNode");
    expect(nodeNameStore.claim("n1", "Beta", "ValueInputNode")).toBe("Alpha");
    expect(nodeNameStore.claim("n1", "1bad", "ValueInputNode")).toBe("Alpha");
    expect(nodeNameStore.byName("Alpha")).toBe("n1");
  });

  it("scopes inner card names to their composite and resolves local scope before the main canvas", () => {
    nodeNameStore.claim("main1", "Tax", "ValueInputNode");
    expect(nodeNameStore.claim("innerA", "Tax", "ValueInputNode", "compA")).toBe("Tax");
    expect(nodeNameStore.claim("innerB", "Tax", "ValueInputNode", "compB")).toBe("Tax");
    expect(nodeNameStore.byName("Tax")).toBe("main1");
    expect(nodeNameStore.byName("Tax", "compA")).toBe("innerA");
    expect(nodeNameStore.byName("Tax", "compB")).toBe("innerB");
    // Unshadowed main-canvas name still resolves from a composite scope.
    nodeNameStore.claim("main2", "Rate", "ValueInputNode");
    expect(nodeNameStore.byName("Rate", "compA")).toBe("main2");
    // Renaming checks uniqueness only inside the same scope.
    nodeNameStore.claim("innerA2", "Sub", "ValueInputNode", "compA");
    expect(nodeNameStore.rename("innerA2", "Tax").ok).toBe(false);
    expect(nodeNameStore.rename("innerA2", "Rate").ok).toBe(true);
    expect(nodeNameStore.byName("Rate", "compA")).toBe("innerA2");
    expect(nodeNameStore.byName("Rate")).toBe("main2");
  });
});
