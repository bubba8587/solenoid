// [[B2]] webTryDesktopFull
import { useState } from "react";
import { isDesktop } from "./fileBridge";
import { CloseIcon } from "./components/CloseIcon";
import "./WebDemoBanner.css";

// Web frontend only, never the Tauri shell; off at the author's request.
const WEB_DEMO_BANNER_ENABLED = false;

export function WebDemoBanner() {
  const [dismissed, setDismissed] = useState(false);
  if (!WEB_DEMO_BANNER_ENABLED || isDesktop() || dismissed) return null;

  const stop = (e: React.PointerEvent | React.MouseEvent) => e.stopPropagation();

  return (
    <div className="solenoid-webdemo" onPointerDown={stop} onMouseDown={stop}>
      <span className="solenoid-webdemo__text">
        You're on the <strong>web app</strong>. Graphs autosave in this browser; desktop adds local files and Obsidian vault access.
      </span>
      <a
        className="solenoid-webdemo__download solenoid-webdemo__download--disabled"
        aria-disabled="true"
        onClick={(e) => e.preventDefault()}
      >
        Download the desktop app
      </a>
      <button
        type="button"
        className="solenoid-webdemo__close"
        title="Dismiss"
        aria-label="Dismiss"
        onClick={() => setDismissed(true)}
      >
        <CloseIcon />
      </button>
    </div>
  );
}
