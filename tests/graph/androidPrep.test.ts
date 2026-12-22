// [[B2]] webTryDesktopFull: the Android shell's manifest patch (docs/android.md).
import { describe, it, expect } from "vitest";
// @ts-expect-error a plain .mjs script, no types
import { patchManifest, patchCrateType } from "../../scripts/android-prep.mjs";

const TEMPLATE = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-permission android:name="android.permission.INTERNET" />
    <application
        android:icon="@mipmap/ic_launcher"
        android:usesCleartextTraffic="\${usesCleartextTraffic}">
        <activity android:name=".MainActivity" />
    </application>
</manifest>
`;

describe("android-prep patchManifest", () => {
  it("asks for no storage permission (the user grants folders), and keeps the template's INTERNET once", () => {
    const out = patchManifest(TEMPLATE) as string;
    expect(out).not.toMatch(/STORAGE/);
    expect(out.match(/android\.permission\.INTERNET/g)).toHaveLength(1);
  });

  it("allows plain http in release too", () => {
    const out = patchManifest(TEMPLATE) as string;
    expect(out).toContain('android:usesCleartextTraffic="true"');
    expect(out).not.toContain("${usesCleartextTraffic}");
  });

  it("is idempotent", () => {
    const once = patchManifest(TEMPLATE) as string;
    expect(patchManifest(once)).toBe(once);
  });
});

describe("android-prep patchCrateType", async () => {
  const { readFileSync } = await import("node:fs");
  const toml = readFileSync("src-tauri/Cargo.toml", "utf8");
  it("is committed for desktop, the rlib alone (`git restore src-tauri/Cargo.toml` after an Android build)", () => {
    expect(toml).toMatch(/^crate-type = \["rlib"\]$/m);
  });
  it("adds the cdylib Android loads, once, and changes nothing else", () => {
    const desktop = toml.replace(/^crate-type = .*$/m, 'crate-type = ["rlib"]');
    const once = patchCrateType(desktop) as string;
    expect(once).toBe(desktop.replace('crate-type = ["rlib"]', 'crate-type = ["cdylib", "rlib"]'));
    expect(patchCrateType(once)).toBe(once);
  });
  it("refuses a manifest with no crate-type line", () => {
    expect(() => patchCrateType("[lib]\n")).toThrow(/crate-type/);
  });
});

describe("the Android capability", async () => {
  const { readFileSync } = await import("node:fs");
  const cap = readFileSync("src-tauri/capabilities/android.json", "utf8");
  // The app reaches only the folders the user grants, through the saf command (docs/android.md § Folders on Android).
  it("grants no file scope", () => {
    expect(cap).not.toMatch(/"fs:/);
    expect(cap).not.toMatch(/storage/);
  });
});
