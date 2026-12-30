// [[C69]]
import { defineConfig } from "vitest/config";

// Headless logic tests — no DOM, no React Flow rendering. Node compute lives in
// pure `data()` methods and standalone helper modules (excelFormula, mathUtils,
// coerce, unit conversion), all exercisable without the UI.
import path from "node:path";

const ALL = ["tests/**/*.test.{ts,tsx}", "scripts/**/*.test.{ts,tsx}", "packages/**/*.test.{ts,tsx}"];
// Files that call vi.mock (a mocked module must not reach another file), stub a
// global before importing the app (the import itself must see the stub), read the
// bundled demo vault (another file's unawaited load can leave it half-imported), or
// assert a module's initial state (another file's import changes it).
// sourceInvariants.test.ts fails a vi.mock file missing from this list.
const ISOLATED = [
  "tests/graph/agentEngine.test.ts",
  "tests/graph/agentTools.test.ts",
  "tests/graph/vaultReturn.test.ts",
  "tests/graph/chartOptionsRead.test.ts",
  "tests/graph/demoVault.test.ts",
  "tests/graph/importObsidianGone.test.ts",
  "tests/graph/fileBridgeDispatch.test.ts",
  "tests/graph/httpBridge.test.ts",
  "tests/graph/documentStorePersist.test.ts",
  "tests/graph/pageWindowDocument.test.ts",
  "tests/graph/documentExamples.test.ts",
  "tests/graph/desktopDocs.test.ts",
  "tests/graph/openData.test.ts",
  "tests/graph/updates.test.ts",
  "tests/graph/fileSession.test.ts",
  "tests/graph/flow/flowHistory.test.ts",
  "tests/graph/autosaveReuse.test.ts",
  "tests/graph/importNoteRepick.test.ts",
  "tests/graph/localFileRace.test.ts",
  "tests/graph/noteMarkdown.test.ts",
  "tests/graph/nodes/sink.test.ts",
  "tests/graph/obsidianCreatesNotes.test.ts",
  "tests/graph/obsidianWriteBatch.test.ts",
  "tests/graph/saveTimeStore.test.ts",
  "tests/graph/sketchExport.test.ts",
];

export default defineConfig({
  resolve: {
    alias: {
      "@solenoid/gantt-layout": path.resolve("packages/gantt-layout/src/index.ts"),
      "@solenoid/gantt-react": path.resolve("packages/gantt-react/src/index.ts"),
    },
  },
  test: {
    environment: "node",
    // The run's own summary, then a tally of its tests by bucket (tests/buckets.mjs).
    reporters: ["default", "./tests/setup/bucketReporter.ts"],
    maxWorkers: 4,
    // Heavy seed tests (delta chain, edit reach) can pass 20 s under full parallel load;
    // 45 s avoids flaky timeouts while still catching real hangs.
    testTimeout: 45_000,
    // Re-importing the node catalog per file was most of the run, so files share each
    // worker's module cache; tests/setup/sharedWorker.ts undoes a file's global edits.
    // A file that mocks a module would leak the mock, so it runs isolated.
    projects: [
      { extends: true, test: { name: "shared", isolate: false, setupFiles: ["tests/setup/graphEngine.ts", "tests/setup/sharedWorker.ts", "tests/setup/nodeRecorder.ts"], include: ALL, exclude: ISOLATED } },
      { extends: true, test: { name: "isolated", setupFiles: ["tests/setup/graphEngine.ts", "tests/setup/nodeRecorder.ts"], include: ISOLATED } },
    ],
  },
});
