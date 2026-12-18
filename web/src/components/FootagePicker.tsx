"use client";

/**
 * Choose footage folders under raw footage/ by name, with what's in them. Used by Create and Ideas, so the
 * creator never types a path: the folder's real name (trailing spaces included) goes to the agent and toolkit.
 */
export interface FootageChoice {
  name: string;
  clips: number;
  size: string;
  scanned: boolean;
}

/** A folder name as shown: a name with stray spaces at the ends shows them as quotes, so it isn't a surprise. */
const shown = (name: string) => (name.trim() === name ? name : `“${name}”`);

export const FootagePicker = ({ folders, chosen, onChange }: {
  folders: FootageChoice[];
  chosen: string[];
  onChange: (chosen: string[]) => void;
}) => {
  const toggle = (name: string) => onChange(chosen.includes(name) ? chosen.filter((n) => n !== name) : [...chosen, name]);
  if (folders.length === 0) {
    return <p className="muted small">No footage yet. Put clips in a folder under <code>raw footage/</code>, then come back.</p>;
  }
  return (
    <fieldset className="footage-picker">
      <legend className="field-label">Footage</legend>
      <ul className="folders">
        {folders.map((f) => (
          <li key={f.name}>
            <label>
              <input type="checkbox" checked={chosen.includes(f.name)} onChange={() => toggle(f.name)} />
              <strong>{shown(f.name)}</strong>
              <span className="muted small"> · {f.clips} clips · {f.size}{f.scanned ? "" : " · not scanned yet (first look takes longer)"}</span>
            </label>
          </li>
        ))}
      </ul>
    </fieldset>
  );
};
