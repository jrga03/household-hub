import { isCreditCard } from "@/lib/accounts/events";
import type { AccountRow } from "@/lib/accounts/projection";
import { categoryProblem } from "@/lib/categories/choices";
import { categoriesInUse, type CategoryList, type CategoryRow } from "@/lib/categories/projection";
import { moveProblem, retiredProblem } from "@/lib/choices";
import { sameOwnership, VISIBILITY_LABELS } from "@/lib/events/ownership";
import { cardPaymentEnvelope, sameEnvelope, UNASSIGNED_ENVELOPE, type Envelope } from "./events";
import type { AllocationRow } from "./projection";

/** The categories and accounts an envelope can name; a card's Paying Account among them. */
export interface EnvelopeRows {
  categories: CategoryRow[];
  accounts: AccountRow[];
}

export const envelopeRowsOf = (list: CategoryList, accounts: AccountRow[]): EnvelopeRows => ({
  categories: [...categoriesInUse(list), ...list.retiredCategories],
  accounts,
});

/** Unassigned, then every category, then every card's Card Payment. */
export const envelopeCandidates = (rows: EnvelopeRows): Envelope[] => [
  UNASSIGNED_ENVELOPE,
  ...rows.categories.map((category): Envelope => ({ kind: "category", id: category.id })),
  ...rows.accounts.filter(isCreditCard).map((card) => cardPaymentEnvelope(card.id)),
];

/**
 * Whether the envelope can hold money in the account: Unassigned, a category
 * that fits it, or the Card Payment of a card seen by the same people.
 * `keepsRetired` lets a retired category or card through.
 */
export function envelopeProblem(
  envelope: Envelope,
  account: AccountRow,
  rows: EnvelopeRows,
  keepsRetired: boolean
): string | null {
  if (envelope.kind === "unassigned") return null;
  if (envelope.kind === "category") {
    const category = rows.categories.find((row) => row.id === envelope.id);
    if (!category) return "That category no longer exists.";
    return categoryProblem(category, account, keepsRetired ? category.id : null);
  }
  const card = rows.accounts.find((row) => row.id === envelope.id);
  if (!card || !isCreditCard(card)) return "That card no longer exists.";
  if (!sameOwnership(card, account)) {
    return `Choose a ${VISIBILITY_LABELS[account.visibility]} card for ${account.name}.`;
  }
  return retiredProblem(card, keepsRetired);
}

/** Money goes into a Card Payment only where the card's bill is paid from (ADR 0013). */
export function paidElsewhereProblem(
  envelope: Envelope,
  account: AccountRow,
  rows: EnvelopeRows
): string | null {
  if (envelope.kind !== "card_payment") return null;
  const card = rows.accounts.find((row) => row.id === envelope.id);
  if (!card || card.payingAccountId === account.id) return null;
  const paying = rows.accounts.find((row) => row.id === card.payingAccountId);
  return `${card.name} is paid from ${paying?.name ?? "another account"}. Choose a card paid from ${account.name}.`;
}

type EditedAllocation = Pick<AllocationRow, "accountId" | "to" | "visibility" | "ownerUserId">;

/** A new allocation goes in an account in use that isn't a card; an edit keeps its own or moves within its visibility. */
export function allocationAccountProblem(
  account: AccountRow,
  allocation?: EditedAllocation
): string | null {
  if (allocation && account.id === allocation.accountId) return null;
  if (isCreditCard(account)) {
    return "A credit card holds no category money. Move money in its Paying Account.";
  }
  return allocation ? moveProblem(account, allocation) : retiredProblem(account);
}

export type Side = "from" | "to";

/**
 * Money can leave a retired category or card, or a Card Payment left behind
 * when the card's Paying Account changed, but never go into one. Pass the
 * allocation only while the edit adds nothing to its destination: then it
 * may keep that destination.
 */
export function allocationEnvelopeProblem(
  side: Side,
  envelope: Envelope,
  account: AccountRow,
  rows: EnvelopeRows,
  allocation?: EditedAllocation
): string | null {
  if (side === "from") return envelopeProblem(envelope, account, rows, true);
  const kept =
    allocation !== undefined &&
    allocation.accountId === account.id &&
    sameEnvelope(allocation.to, envelope);
  const fit = envelopeProblem(envelope, account, rows, kept);
  return fit ?? (kept ? null : paidElsewhereProblem(envelope, account, rows));
}

export const allocationAccountChoices = (accounts: AccountRow[], allocation?: EditedAllocation) =>
  accounts.filter((account) => allocationAccountProblem(account, allocation) === null);

export const allocationEnvelopeChoices = (
  side: Side,
  account: AccountRow,
  rows: EnvelopeRows,
  allocation?: EditedAllocation
) =>
  envelopeCandidates(rows).filter(
    (envelope) => allocationEnvelopeProblem(side, envelope, account, rows, allocation) === null
  );
