import { requestSync } from "@/lib/sync/triggers";
import { sameEnvelope, type Envelope } from "@/lib/allocations/events";
import type { Cents } from "@/lib/currency";
import { isTransactionStatus, type TransactionStatus } from "@/lib/transactions/events";
import {
  checkTransferDetails,
  TRANSFER_CREATED,
  TRANSFER_EDITED,
  TRANSFER_ENTITY,
  TRANSFER_MARKED_CLEARED,
  TRANSFER_MARKED_PENDING,
  TRANSFER_REMOVED,
  TRANSFER_RESTORED,
  TRANSFER_VERSIONS,
  type TransferDetails,
} from "@/lib/transfers/events";
import { getTransfer, type TransferRow } from "@/lib/transfers/projection";
import type { Actor } from "./accounts";
import { appenderFor } from "./append";
import { changeEach } from "./bulk";
import {
  transferEnvelopeProblem,
  transferFromProblem,
  transferToProblem,
} from "@/lib/transfers/choices";
import { loadEnvelopeRows, refuse, requireAccount } from "./records";

export interface TransferInput {
  date: string;
  amountCents: Cents;
  fromAccountId: string;
  toAccountId: string;
  fromEnvelope: Envelope;
  toEnvelope: Envelope;
  description?: string;
  notes?: string;
}

export interface NewTransferInput extends TransferInput {
  /** Cleared unless the member says it's pending. */
  status?: string;
}

const appendTransferEvent = appenderFor(TRANSFER_ENTITY, TRANSFER_VERSIONS);

function checkedDetails(input: TransferInput): TransferDetails {
  const { details, problem } = checkTransferDetails({ ...input });
  if (problem !== null) throw new Error(problem);
  return details;
}

/** Checks the accounts and envelopes as the form's choices do; resolves the From account. */
async function checkChoices(details: TransferDetails, transfer?: TransferRow) {
  const from = await requireAccount(details.fromAccountId);
  const to = await requireAccount(details.toAccountId);
  refuse(transferFromProblem(from, transfer));
  refuse(transferToProblem(to, from, transfer));
  const rows = await loadEnvelopeRows([details.fromEnvelope, details.toEnvelope]);
  const ends = { from, to, fromEnvelope: details.fromEnvelope };
  refuse(transferEnvelopeProblem("from", details.fromEnvelope, ends, rows, transfer));
  refuse(transferEnvelopeProblem("to", details.toEnvelope, ends, rows, transfer));
  return from;
}

/** Works offline; the transfer is seen by the same people as its two accounts (ADR 0006). */
export async function addTransfer(actor: Actor, input: NewTransferInput): Promise<{ id: string }> {
  const details = checkedDetails(input);
  const status = input.status ?? "cleared";
  if (!isTransactionStatus(status)) throw new Error("Choose Cleared or Pending.");
  const from = await checkChoices(details);

  const id = crypto.randomUUID();
  await appendTransferEvent(actor, { ...from, id }, TRANSFER_CREATED, { ...details, status });
  requestSync();
  return { id };
}

async function requireTransfer(transferId: string): Promise<TransferRow> {
  const transfer = await getTransfer(transferId);
  if (!transfer) throw new Error("That transfer no longer exists.");
  return transfer;
}

const sameDetails = (a: TransferDetails, b: TransferDetails) =>
  a.date === b.date &&
  a.amountCents === b.amountCents &&
  a.fromAccountId === b.fromAccountId &&
  a.toAccountId === b.toAccountId &&
  sameEnvelope(a.fromEnvelope, b.fromEnvelope) &&
  sameEnvelope(a.toEnvelope, b.toEnvelope) &&
  a.description === b.description &&
  a.notes === b.notes;

/**
 * Any detail, as a whole, within the transfer's visibility (ADR 0002). One on
 * a retired account or category stays editable; only a move onto a retired
 * one is refused. False when nothing changed, so nothing was saved.
 */
export async function editTransfer(
  actor: Actor,
  transferId: string,
  input: TransferInput
): Promise<boolean> {
  const details = checkedDetails(input);
  const transfer = await requireTransfer(transferId);
  // A re-sent unchanged edit would carry a later HLC and undo another device's edit.
  if (sameDetails(details, transfer)) return false;
  const changesChoices =
    details.fromAccountId !== transfer.fromAccountId ||
    details.toAccountId !== transfer.toAccountId ||
    !sameEnvelope(details.fromEnvelope, transfer.fromEnvelope) ||
    !sameEnvelope(details.toEnvelope, transfer.toEnvelope);
  if (changesChoices) await checkChoices(details, transfer);
  await appendTransferEvent(actor, transfer, TRANSFER_EDITED, { ...details });
  requestSync();
  return true;
}

async function appendChange(
  actor: Actor,
  transferId: string,
  eventType:
    | typeof TRANSFER_MARKED_CLEARED
    | typeof TRANSFER_MARKED_PENDING
    | typeof TRANSFER_REMOVED
    | typeof TRANSFER_RESTORED
): Promise<void> {
  const transfer = await requireTransfer(transferId);
  await appendTransferEvent(actor, transfer, eventType, {});
  requestSync();
}

/** One status for both legs, resolved apart from the details. */
export const setTransferStatus = (actor: Actor, transferId: string, status: TransactionStatus) =>
  appendChange(
    actor,
    transferId,
    status === "cleared" ? TRANSFER_MARKED_CLEARED : TRANSFER_MARKED_PENDING
  );

export const removeTransfer = (actor: Actor, transferId: string) =>
  appendChange(actor, transferId, TRANSFER_REMOVED);

/** Undoes a removal; the transfer comes back with its latest details and status. */
export const restoreTransfer = (actor: Actor, transferId: string) =>
  appendChange(actor, transferId, TRANSFER_RESTORED);

export const removeTransfers = (actor: Actor, transferIds: string[]) =>
  changeEach(
    transferIds,
    requireTransfer,
    (transfer) => transfer.removed,
    (transfer) => removeTransfer(actor, transfer.id)
  );

export const restoreTransfers = (actor: Actor, transferIds: string[]) =>
  changeEach(
    transferIds,
    requireTransfer,
    (transfer) => !transfer.removed,
    (transfer) => restoreTransfer(actor, transfer.id)
  );

export const setTransfersStatus = (
  actor: Actor,
  transferIds: string[],
  status: TransactionStatus
) =>
  changeEach(
    transferIds,
    requireTransfer,
    (transfer) => transfer.status === status,
    (transfer) => setTransferStatus(actor, transfer.id, status)
  );
