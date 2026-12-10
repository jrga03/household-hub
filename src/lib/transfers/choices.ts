import { isCreditCard } from "@/lib/accounts/events";
import type { AccountRow } from "@/lib/accounts/projection";
import {
  envelopeCandidates,
  envelopeProblem,
  paidElsewhereProblem,
  type EnvelopeRows,
  type Side,
} from "@/lib/allocations/choices";
import { cardPaymentEnvelope, sameEnvelope, type Envelope } from "@/lib/allocations/events";
import { moveProblem, retiredProblem } from "@/lib/choices";
import { sameOwnership } from "@/lib/events/ownership";
import type { TransferRow } from "./projection";

type EditedTransfer = Pick<
  TransferRow,
  "fromAccountId" | "toAccountId" | "fromEnvelope" | "toEnvelope" | "visibility" | "ownerUserId"
>;

/** Money never leaves a card; a new transfer leaves an account in use, an edit keeps its own or stays in its visibility. */
export function transferFromProblem(account: AccountRow, transfer?: EditedTransfer): string | null {
  if (transfer && account.id === transfer.fromAccountId) return null;
  if (isCreditCard(account)) {
    return "Money can't be transferred out of a credit card. Record a cash advance as a card expense plus income.";
  }
  return transfer ? moveProblem(account, transfer) : retiredProblem(account);
}

/** Another account seen by the same people as `from` (ADR 0006); an edit may keep its own. */
export function transferToProblem(
  account: AccountRow,
  from: AccountRow,
  transfer?: EditedTransfer
): string | null {
  if (account.id === from.id) return "Choose two different accounts.";
  if (transfer && account.id === transfer.toAccountId) return null;
  if (transfer) return moveProblem(account, transfer);
  if (!sameOwnership(account, from)) {
    return `Choose an account seen by the same people as ${from.name}.`;
  }
  return retiredProblem(account);
}

interface Ends {
  from: AccountRow;
  to: AccountRow;
  /** The envelope the money leaves; the arrival depends on it. */
  fromEnvelope: Envelope;
}

/** The edit keeps this envelope on this account, so a card paid elsewhere since stays. */
const keepsArrival = (envelope: Envelope, to: AccountRow, transfer?: EditedTransfer) =>
  transfer !== undefined &&
  transfer.toAccountId === to.id &&
  sameEnvelope(transfer.toEnvelope, envelope);

/**
 * Money into a card leaves and arrives as its own Card Payment: that is paying
 * it. Otherwise each envelope fits its own account, and Card Payment money
 * arrives only as the same Card Payment, where the card is paid from (ADR 0013).
 * An edit may keep a retired category or card it already uses.
 */
export function transferEnvelopeProblem(
  side: Side,
  envelope: Envelope,
  { from, to, fromEnvelope }: Ends,
  rows: EnvelopeRows,
  transfer?: EditedTransfer
): string | null {
  if (isCreditCard(to)) {
    return sameEnvelope(envelope, cardPaymentEnvelope(to.id))
      ? null
      : `Pay ${to.name} from its Card Payment.`;
  }
  const current = side === "from" ? transfer?.fromEnvelope : transfer?.toEnvelope;
  const kept = current !== undefined && sameEnvelope(current, envelope);
  const fit = envelopeProblem(envelope, side === "from" ? from : to, rows, kept);
  if (fit !== null || keepsArrival(envelope, to, transfer)) return fit;
  if (side === "to" && fromEnvelope.kind === "card_payment") {
    const card = rows.accounts.find((row) => row.id === fromEnvelope.id);
    // Freeing bill money is a deliberate allocation, never a side effect of a transfer.
    if (card && !sameEnvelope(fromEnvelope, envelope)) {
      return `Money from ${card.name}'s Card Payment must arrive in ${card.name}'s Card Payment. To use it for something else, move it to Unassigned first.`;
    }
  }
  return paidElsewhereProblem(envelope, to, rows);
}

export const transferFromChoices = (accounts: AccountRow[], transfer?: EditedTransfer) =>
  accounts.filter((account) => transferFromProblem(account, transfer) === null);

/**
 * shortcut: a card is offered only as the transfer's own destination, since
 * Pay card records new card payments; offer cards here if that action goes.
 */
export const transferToChoices = (
  accounts: AccountRow[],
  from: AccountRow,
  transfer?: EditedTransfer
) =>
  accounts.filter(
    (account) =>
      transferToProblem(account, from, transfer) === null &&
      (!isCreditCard(account) || account.id === transfer?.toAccountId)
  );

export const transferEnvelopeChoices = (
  side: Side,
  ends: Ends,
  rows: EnvelopeRows,
  transfer?: EditedTransfer
) =>
  envelopeCandidates(rows).filter(
    (envelope) => transferEnvelopeProblem(side, envelope, ends, rows, transfer) === null
  );
