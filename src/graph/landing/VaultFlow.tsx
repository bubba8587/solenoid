// [[B1]] obsidianBet: the About page's Obsidian tile, a vault's notes going into Solenoid and its results coming back.
import solenoidIcon from "../../logo/solenoidicon.svg";
// Obsidian's mark from simple-icons (CC0), src/logo/obsidian.svg.
import obsidianIcon from "../../logo/obsidian.svg";
import "./VaultFlow.css";

/** Obsidian and Solenoid as two app tiles, an arrow over (notes and properties in) and one back (results out). */
export function VaultFlow() {
  return (
    <div className="sol-vaultflow" role="img" aria-label="Notes and properties flow from an Obsidian vault into Solenoid, and computed properties and new notes flow back">
      <div className="sol-vaultflow__app">
        <div className="sol-vaultflow__tile sol-vaultflow__tile--obsidian">
          <span style={{ WebkitMaskImage: `url("${obsidianIcon}")`, maskImage: `url("${obsidianIcon}")` }} />
        </div>
      </div>
      <svg className="sol-vaultflow__arrows" viewBox="0 0 200 120" aria-hidden="true">
        <defs>
          <marker id="sol-vf-head" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0 0 L10 5 L0 10 Z" fill="currentColor" />
          </marker>
        </defs>
        <path d="M14 44 C 60 8, 140 8, 186 44" markerEnd="url(#sol-vf-head)" />
        <path d="M186 76 C 140 112, 60 112, 14 76" markerEnd="url(#sol-vf-head)" />
      </svg>
      <div className="sol-vaultflow__app">
        <div className="sol-vaultflow__tile sol-vaultflow__tile--solenoid">
          <span style={{ WebkitMaskImage: `url("${solenoidIcon}")`, maskImage: `url("${solenoidIcon}")` }} />
        </div>
      </div>
    </div>
  );
}
