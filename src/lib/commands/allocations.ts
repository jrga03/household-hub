import { requestSync } from "@/lib/sync/triggers";
import { allocationAccountProblem, allocationEnvelopeProblem } from "@/lib/allocations/choices";
import type { AccountRow } from "@/lib/accounts/projection";
import {
  ALLOCATION_CREATED,
  ALLOCATION_EDITED,
  ALLOCATION_ENTITY,
  ALLOCATION_REMOVED,
  ALLOCATION_RESTORED,
  ALLOCATION_VERSIONS,
  checkAllocationDetails,
  sameEnvelope,
  cardPaymentEnvelope,
  UNASSIGNED_ENVELOPE,
  type AllocationDetails,
} from "@/lib/allocations/events";
import { getAllocation, type AllocationRow } from "@/lib/allocations/projection";
import type { Cents } from "@/lib/currency";
import type { Actor } from "./accounts";
import { appenderFor } from "./append";
import { loadEnvelopeRows, refuse, requireAccount } from "./records";

export type AllocationInput = AllocationDetails;

const appendAllocationEvent = appenderFor(ALLOCATION_ENTITY, ALLOCATION_VERSIONS);

function checkedDetails(input: AllocationInput): AllocationDetails {
  const { details, problem } = checkAllocationDetails({ ...input });
  if (problem !== null) throw new Error(problem);
  return details;
}

/**
 * Checks both envelopes as the form's choices do. Moving more than an envelope
 * holds is allowed: two offline devices can't be stopped from both spending
 * it, so a negative envelope is shown instead. `kept` is the allocation being
 * edited while the edit adds nothing to its destination.
 */
async function checkEnvelopes(
  details: AllocationDetails,
  account: AccountRow,
  kept?: AllocationRow
): Promise<void> {
  const rows = await loadEnvelopeRows([details.from, details.to]);
  refuse(allocationEnvelopeProblem("from", details.from, account, rows));
  refuse(allocationEnvelopeProblem("to", details.to, account, rows, kept));
}

/** Works offline; the allocation is seen by the same people as its account. */
export async function addAllocation(actor: Actor, input: AllocationInput): Promise<{ id: string }> {
  const details = checkedDetails(input);
  const account = await requireAccount(details.accountId);
  refuse(allocationAccountProblem(account));
  await checkEnvelopes(details, account);

  const id = crypto.randomUUID();
  await appendAllocationEvent(actor, { ...account, id }, ALLOCATION_CREATED, { ...details });
  requestSync();
  return { id };
}

export interface PaymentReservation {
  account: AccountRow;
  cardId: string;
  amountCents: Cents;
  date: string;
}

/**
 * Unassigned → the card's Card Payment in an account the card isn't paid
 * from, skipping the paid-elsewhere check: a payment from there drains it in the
 * same change, so no reservation stays outside the Paying Account.
 */
export async function reserveToPayFrom(
  actor: Actor,
  { account, cardId, amountCents, date }: PaymentReservation
): Promise<void> {
  const details = checkedDetails({
    date,
    accountId: account.id,
    from: UNASSIGNED_ENVELOPE,
    to: cardPaymentEnvelope(cardId),
    amountCents,
  });
  await appendAllocationEvent(actor, { ...account, id: crypto.randomUUID() }, ALLOCATION_CREATED, {
    ...details,
  });
}

async function requireAllocation(allocationId: string): Promise<AllocationRow> {
  const allocation = await getAllocation(allocationId);
  if (!allocation) throw new Error("That allocation no longer exists.");
  return allocation;
}

const sameDetails = (a: AllocationDetails, b: AllocationDetails) =>
  a.date === b.date &&
  a.accountId === b.accountId &&
  sameEnvelope(a.from, b.from) &&
  sameEnvelope(a.to, b.to) &&
  a.amountCents === b.amountCents;

/**
 * Any detail, including the account, within the same visibility (ADR 0002).
 * An allocation on a retired account or into a retired category stays
 * editable, but can't move onto a retired one or put more money into it.
 * False when nothing changed, so nothing was saved.
 */
export async function editAllocation(
  actor: Actor,
  allocationId: string,
  input: AllocationInput
): Promise<boolean> {
  const details = checkedDetails(input);
  const allocation = await requireAllocation(allocationId);
  if (allocation.removed) throw new Error("That allocation was removed.");
  // A re-sent unchanged edit would carry a later HLC and undo another device's edit.
  if (sameDetails(details, allocation)) return false;
  const account = await requireAccount(details.accountId);
  const accountChanged = details.accountId !== allocation.accountId;
  refuse(allocationAccountProblem(account, allocation));
  const addsToDestination =
    accountChanged ||
    !sameEnvelope(details.to, allocation.to) ||
    details.amountCents > allocation.amountCents;
  await checkEnvelopes(details, account, addsToDestination ? undefined : allocation);

  await appendAllocationEvent(actor, allocation, ALLOCATION_EDITED, { ...details });
  requestSync();
  return true;
}

async function appendChange(
  actor: Actor,
  allocationId: string,
  eventType: typeof ALLOCATION_REMOVED | typeof ALLOCATION_RESTORED
): Promise<void> {
  const allocation = await requireAllocation(allocationId);
  await appendAllocationEvent(actor, allocation, eventType, {});
  requestSync();
}

export const removeAllocation = (actor: Actor, allocationId: string) =>
  appendChange(actor, allocationId, ALLOCATION_REMOVED);

/** Undoes a removal; the allocation comes back with its latest details. */
export const restoreAllocation = (actor: Actor, allocationId: string) =>
  appendChange(actor, allocationId, ALLOCATION_RESTORED);
