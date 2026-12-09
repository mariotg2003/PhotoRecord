import { useState, type FormEvent } from "react";
import { isAppearance, type Appearance } from "../data/appearance";
import Modal from "./Modal";

type Props = { initial: Appearance; shared: boolean; onClose: () => void; onSave: (value: Appearance) => Promise<void> };

export default function AppearanceModal({ initial, shared, onClose, onSave }: Props) {
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    const next = {
      ...draft, brand: draft.brand.trim(), headerSubtitle: draft.headerSubtitle.trim(),
      eyebrow: draft.eyebrow.trim(), heading: draft.heading.trim(),
      headingHighlight: draft.headingHighlight.trim(), intro: draft.intro.trim()
    };
    if (!isAppearance(next)) { setError("Completa todos los textos con un máximo de 300 caracteres."); return; }
    setBusy(true); setError("");
    try { await onSave(next); onClose(); }
    catch (reason) { setError(`No se pudieron guardar los textos: ${String(reason)}`); setBusy(false); }
  }

  return <Modal title="Personalizar textos" subtitle={shared ? "Estos textos se comparten entre los usuarios." : "Estos textos se guardan en este navegador."} onClose={onClose} busy={busy}>
    <form className="pr-form" onSubmit={(event) => void submit(event)}>
      {error && <p className="pr-error" role="alert">{error}</p>}
      <label className="pr-field">NOMBRE EN LA CABECERA<input maxLength={300} value={draft.brand} onChange={(event) => setDraft({ ...draft, brand: event.target.value })} required /></label>
      <label className="pr-field">SUBTÍTULO DE CABECERA<input maxLength={300} value={draft.headerSubtitle} onChange={(event) => setDraft({ ...draft, headerSubtitle: event.target.value })} required /></label>
      <label className="pr-field">TEXTO SOBRE LA BIENVENIDA<input maxLength={300} value={draft.eyebrow} onChange={(event) => setDraft({ ...draft, eyebrow: event.target.value })} required /></label>
      <label className="pr-field">TÍTULO DE BIENVENIDA<input maxLength={300} value={draft.heading} onChange={(event) => setDraft({ ...draft, heading: event.target.value })} required /></label>
      <label className="pr-field">FINAL RESALTADO DEL TÍTULO<input maxLength={300} value={draft.headingHighlight} onChange={(event) => setDraft({ ...draft, headingHighlight: event.target.value })} required /></label>
      <label className="pr-field">PRESENTACIÓN<textarea maxLength={300} value={draft.intro} onChange={(event) => setDraft({ ...draft, intro: event.target.value })} required /></label>
      <button className="pr-button" disabled={busy}>{busy ? "Guardando..." : "Guardar textos"}</button>
    </form>
  </Modal>;
}
