import { VISIBILITY_LABELS, type Ownership } from "@/lib/events/ownership";
import { payingAccountChoices } from "@/lib/accounts/paying-account";
import { getAccount, type AccountRow } from "@/lib/accounts/projection";
import { getCategory, type CategoryRow } from "@/lib/categories/projection";
import type { EnvelopeRows } from "@/lib/allocations/choices";
import type { Envelope } from "@/lib/allocations/events";
import { retiredProblem } from "@/lib/choices";

/** Throws the problem a choices predicate found, if any. */
export function refuse(problem: string | null): void {
  if (problem !== null) throw new Error(problem);
}

export const refuseRetired = (record: { name: string; retired: boolean }) =>
  refuse(retiredProblem(record));

const conjunction = new Intl.ListFormat("en", { type: "conjunction" });

/** Only a retired record that nothing ever used can be deleted; `history` says what used it. */
export function refuseDelete(record: { name: string; retired: boolean }, history: string[]): void {
  if (!record.retired) throw new Error(`Retire ${record.name} before deleting it.`);
  if (history.length > 0) {
    throw new Error(`${record.name} has ${conjunction.format(history)}, so it stays retired.`);
  }
}

export async function requireAccount(accountId: string): Promise<AccountRow> {
  const account = await getAccount(accountId);
  if (!account) throw new Error("That account no longer exists.");
  return account;
}

export async function requireCategory(categoryId: string): Promise<CategoryRow> {
  const category = await getCategory(categoryId);
  if (!category) throw new Error("That category no longer exists.");
  return category;
}

/** The categories and cards the envelopes name, and each card's Paying Account, that are on this device. */
export async function loadEnvelopeRows(envelopes: Envelope[]): Promise<EnvelopeRows> {
  const idsOf = (kind: Envelope["kind"]) =>
    envelopes.flatMap((envelope) =>
      envelope.kind === kind && envelope.kind !== "unassigned" ? [envelope.id] : []
    );
  const present = <T>(rows: (T | undefined)[]) => rows.filter((row) => row !== undefined);
  const categories = present(await Promise.all(idsOf("category").map(getCategory)));
  const cards = present(await Promise.all(idsOf("card_payment").map(getAccount)));
  const payingIds = cards.flatMap((card) => (card.payingAccountId ? [card.payingAccountId] : []));
  const paying = present(await Promise.all(payingIds.map(getAccount)));
  return { categories, accounts: [...cards, ...paying] };
}

/** Checked against this device's accounts; the pickers offer the same choices. */
export async function checkPayingAccount(payingAccountId: string, card: Ownership): Promise<void> {
  const paying = await getAccount(payingAccountId);
  if (!paying || payingAccountChoices([paying], card).length === 0) {
    throw new Error(
      `Choose a ${VISIBILITY_LABELS[card.visibility]} account in use, other than a credit card, to pay this card from.`
    );
  }
}
