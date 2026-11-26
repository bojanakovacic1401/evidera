import { ExternalLink } from "lucide-react";
import { useEffect, useState } from "react";
import type { Evidence, EvidenceRef } from "../../shared/contracts.ts";
import { projectApi } from "../api.ts";
import { useLanguage } from "../language.tsx";
import { Modal } from "./UI.tsx";

export function EvidenceDialog({ reference, projectId, dismiss }: { reference: EvidenceRef; projectId: string; dismiss: () => void }) {
  const { t, language, evidenceLabels } = useLanguage();
  const [evidence, setEvidence] = useState<Evidence>();
  const [error, setError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    projectApi(projectId).evidence(reference.id, controller.signal)
      .then(setEvidence)
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [reference.id, projectId]);

  return (
    <Modal title={reference.fileName} onClose={dismiss}>
      <p className="document-location">{evidenceLabels[reference.kind]} · {t(reference.location, reference.locationEn)}</p>
      {evidence ? <pre className="evidence-text">{evidence.text}</pre> : <p role="status">{error
        ? t("Dokaz trenutno nije dostupan.", "This evidence is currently unavailable.") : t("Učitavanje dokaza…", "Loading evidence…")}</p>}
      <a className="button secondary" href={projectApi(projectId).evidencePdf(reference.id, language)} target="_blank" rel="noreferrer">
        {t("Otvori ceo dokument kao PDF", "Open full document as PDF")} <ExternalLink size={16} />
      </a>
    </Modal>
  );
}
