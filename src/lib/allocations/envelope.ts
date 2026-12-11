import type { AllocationRow } from "@/lib/allocations/projection";
import { sameEnvelope, UNASSIGNED_ENVELOPE, type Envelope } from "@/lib/allocations/events";
import type { BalanceCorrectionRow } from "@/lib/corrections/projection";
import type { TransactionRow } from "@/lib/transactions/projection";
import type { TransferRow } from "@/lib/transfers/projection";

export function envelopeLabel(
  envelope: Envelope,
  categories: Map<string, string>,
  accounts: Map<string, string>
): string {
  if (envelope.kind === "unassigned") return "Unassigned";
  if (envelope.kind === "category") return categories.get(envelope.id) ?? "A category";
  return `Card Payment · ${accounts.get(envelope.id) ?? "A card"}`;
}

/** A transfer's envelope, or "from → to" when it arrives in a different one (ADR 0013). */
export function transferEnvelopeLabel(
  transfer: { fromEnvelope: Envelope; toEnvelope: Envelope },
  categories: Map<string, string>,
  accounts: Map<string, string>
): string {
  const from = envelopeLabel(transfer.fromEnvelope, categories, accounts);
  if (sameEnvelope(transfer.fromEnvelope, transfer.toEnvelope)) return from;
  return `${from} → ${envelopeLabel(transfer.toEnvelope, categories, accounts)}`;
}

/** The envelopes a record touches; a transaction without a category touches Unassigned. */
export function envelopesOf(
  record: TransactionRow | TransferRow | BalanceCorrectionRow | AllocationRow
): Envelope[] {
  if ("categoryId" in record) {
    return [
      record.categoryId === null
        ? UNASSIGNED_ENVELOPE
        : { kind: "category", id: record.categoryId },
    ];
  }
  if ("fromEnvelope" in record) return [record.fromEnvelope, record.toEnvelope];
  if ("envelope" in record) return [record.envelope];
  return [record.from, record.to];
}
