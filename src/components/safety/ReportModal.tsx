"use client";

import { Flag, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useApp } from "@/components/providers/AppProviders";
import type { ReportReason, ReportTargetType } from "@/lib/types";

interface ReportModalProps {
  open: boolean;
  targetType: ReportTargetType;
  targetId: string;
  targetLabel: string;
  onClose: () => void;
}

const REASONS: Array<{ value: ReportReason; label: string }> = [
  { value: "spam", label: "Spam or unwanted promotion" },
  { value: "harassment", label: "Harassment or abusive behavior" },
  { value: "unsafe_meetup", label: "Unsafe meetup location or logistics" },
  { value: "inappropriate_content", label: "Inappropriate content or photo" },
  { value: "other", label: "Other safety concern" },
];

export function ReportModal({
  open,
  targetType,
  targetId,
  targetLabel,
  onClose,
}: ReportModalProps) {
  const { repo } = useApp();
  const [reason, setReason] = useState<ReportReason>("unsafe_meetup");
  const [details, setDetails] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await repo.social.submitReport({
        targetType,
        targetId,
        reason,
        details,
      });
      setSubmitted(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to submit report.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="Submit safety report">
      <div className="modal-panel stack-md" onClick={(e) => e.stopPropagation()}>
        <div className="row-between">
          <div className="row">
            <Flag size={18} />
            <h2 style={{ fontSize: 18 }}>Report {targetType}</h2>
          </div>
          <button type="button" className="btn btn--ghost btn--icon" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        {submitted ? (
          <div className="stack-md">
            <div className="banner banner--success">
              Report recorded for moderation review. Thank you for helping keep Tubwiggles safe.
            </div>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => {
                setSubmitted(false);
                setDetails("");
                onClose();
              }}
            >
              Done
            </button>
          </div>
        ) : (
          <form className="stack-md" onSubmit={(e) => void handleSubmit(e)}>
            <p className="muted" style={{ fontSize: 14 }}>
              Reporting: <strong>{targetLabel}</strong>
            </p>
            {error && <div className="banner banner--danger">{error}</div>}
            <label className="field">
              <span className="field__label">Reason</span>
              <select
                className="select"
                value={reason}
                onChange={(e) => setReason(e.target.value as ReportReason)}
              >
                {REASONS.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field__label">Additional details (optional)</span>
              <textarea
                className="textarea"
                maxLength={1000}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                placeholder="Share helpful context for operator review..."
              />
            </label>
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button type="button" className="btn btn--outline" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="btn btn--danger" disabled={submitting}>
                {submitting ? "Submitting..." : "Submit Report"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
