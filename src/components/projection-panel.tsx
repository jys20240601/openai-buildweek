"use client";

import type { CollaborationProjection, CompletionGate } from "@/lib/collab-projection";
import { useLocale } from "@/components/locale-provider";
import type { MessageKey } from "@/lib/i18n";

const GATE_KEYS: Record<CompletionGate, MessageKey> = {
  required_tasks: "requiredTasks",
  required_artifact: "requiredArtifact",
  independent_review: "independentReview",
  host_publication: "hostPublication",
};

const STATE_KEYS: Record<CollaborationProjection["completionState"], MessageKey> = {
  incomplete: "incomplete",
  ready_for_publication: "readyForPublication",
  complete: "complete",
};

export function ProjectionPanel({
  projection,
  surface,
  compact = false,
}: {
  projection: CollaborationProjection;
  surface: "board" | "post" | "office" | "results" | "artifacts" | "my-page";
  compact?: boolean;
}) {
  const { t } = useLocale();
  return (
    <section
      className={`projection-panel${compact ? " compact" : ""}`}
      data-testid={`projection-${surface}`}
      data-projection={JSON.stringify(projection)}
      aria-label={t("completion")}
    >
      <div className="projection-summary">
        <span>{t("progress")}</span>
        <strong>{projection.progress}%</strong>
        <span className={`projection-state ${projection.completionState}`}>{t(STATE_KEYS[projection.completionState])}</span>
      </div>
      <progress max={100} value={projection.progress}>{projection.progress}%</progress>
      <p>{t("approvedTasks")} {projection.task.approvedCount}/{projection.task.requiredCount}</p>
      {projection.unmetGates.length > 0 ? (
        <ul aria-label={t("unmetGates")}>
          {projection.unmetGates.map((gate) => <li key={gate}>{t(GATE_KEYS[gate])}</li>)}
        </ul>
      ) : <p className="projection-ready">{t("emptyGates")}</p>}
    </section>
  );
}
