import { useRef } from "react";
import type { ChangeEvent } from "react";
import type { DemoDocument } from "../../shared/contracts.ts";

interface Props {
  disabled: boolean;
  hasDemo: boolean;
  loadDemo: () => void;
  reset: () => void;
  importStatement: (file: File) => void;
  importDocument: (file: File) => void;
  addDemoDocument: (id: DemoDocument) => void;
}

export function Toolbar(props: Props) {
  const csv = useRef<HTMLInputElement>(null);
  const json = useRef<HTMLInputElement>(null);

  function readFile(event: ChangeEvent<HTMLInputElement>, importFile: (file: File) => void) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (file) importFile(file);
  }

  return (
    <div className="toolbar">
      <div className="actions">
        <button type="button" className="primary" onClick={props.loadDemo} disabled={props.disabled || props.hasDemo}>
          Učitaj demo
        </button>
        <button type="button" onClick={() => csv.current?.click()} disabled={props.disabled}>Uvezi izvod (CSV)</button>
        <button type="button" onClick={() => json.current?.click()} disabled={props.disabled}>Uvezi dokument (JSON)</button>
        <button type="button" onClick={props.reset} disabled={props.disabled}>Resetuj sesiju</button>
        <input type="file" accept=".csv,text/csv" ref={csv} hidden aria-label="CSV izvod"
          onChange={event => readFile(event, props.importStatement)} />
        <input type="file" accept=".json,application/json" ref={json} hidden aria-label="JSON dokument"
          onChange={event => readFile(event, props.importDocument)} />
      </div>
      {props.hasDemo && (
        <div className="actions demo-actions" aria-label="Demo dokumenti">
          <button type="button" onClick={() => props.addDemoDocument("racun-rucak")} disabled={props.disabled}>
            Dodaj račun za ručak
          </button>
          <button type="button" onClick={() => props.addDemoDocument("aneks-kasniji")} disabled={props.disabled}>
            Dodaj aneks od 20.11.
          </button>
          <button type="button" onClick={() => props.addDemoDocument("aneks-vazeci")} disabled={props.disabled}>
            Dodaj aneks od 10.11.
          </button>
        </div>
      )}
    </div>
  );
}
