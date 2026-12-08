// [[A1]] visualGraphCalculator, [[layout-chrome#The z-index ladder]]
import { describe, it, expect, afterEach } from "vitest";
import { canvasCover, revealCanvas } from "../../src/graph/canvasCover";
import { registerChrome, toggleChrome } from "../../src/graph/chromeToggle";
import { inspectorStore } from "../../src/graph/inspectorStore";
import { addMenuRequest } from "../../src/graph/addMenuStore";

describe("a surface over the canvas", () => {
  const leaves: (() => void)[] = [];
  const cover = () => {
    let open = true;
    const leave = canvasCover.add(() => { open = false; leave(); });
    leaves.push(leave);
    return () => open;
  };
  afterEach(() => { for (const l of leaves.splice(0)) l(); inspectorStore.close(); });

  it("is covering until it closes, and revealCanvas closes every one", () => {
    expect(canvasCover.covered()).toBe(false);
    const a = cover(), b = cover();
    expect(canvasCover.covered()).toBe(true);
    revealCanvas();
    expect([a(), b(), canvasCover.covered()]).toEqual([false, false, false]);
  });

  it("a chrome button under it shows its panel instead of flipping it unseen", () => {
    let navOpen = true;
    const unreg = registerChrome("navigator", { isOpen: () => navOpen, setOpen: (o) => { navOpen = o; } });
    const board = cover();
    toggleChrome("navigator");
    expect([navOpen, board()]).toEqual([true, false]);
    toggleChrome("navigator");
    expect(navOpen).toBe(false);
    unreg();
  });

  it("the Inspector and Add node close it before they open", () => {
    inspectorStore.open();
    let board = cover();
    inspectorStore.toggle();
    expect([inspectorStore.get(), board()]).toEqual([true, false]);
    board = cover();
    let added = false;
    const unreg = addMenuRequest.register(() => { added = true; });
    addMenuRequest.open(0, 0);
    expect([added, board()]).toEqual([true, false]);
    unreg();
  });
});
