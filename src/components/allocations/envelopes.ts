import { isCreditCard } from "@/lib/accounts/events";
import type { AccountRow } from "@/lib/accounts/projection";
import { cardPaymentEnvelope, UNASSIGNED_ENVELOPE, type Envelope } from "@/lib/allocations/events";
import { categoriesInUse, type CategoryList, type CategoryRow } from "@/lib/categories/projection";
import type { Cents } from "@/lib/currency";
import { byName } from "@/lib/utils/sort";

/** Radix Select holds strings: "unassigned", "category:<id>" or "card_payment:<id>". */
export const envelopeKey = (envelope: Envelope) =>
  envelope.kind === "unassigned" ? envelope.kind : `${envelope.kind}:${envelope.id}`;

export function envelopeFromKey(key: string): Envelope | null {
  if (key === "unassigned") return UNASSIGNED_ENVELOPE;
  const [kind, id] = key.split(":");
  if (!id || (kind !== "category" && kind !== "card_payment")) return null;
  return { kind, id };
}

/** Every category's name on this device, retired ones included, by category ID. */
export function categoryNames(list: CategoryList): Map<string, string> {
  const categories = [...categoriesInUse(list), ...list.retiredCategories];
  return new Map(categories.map((category) => [category.id, category.name]));
}

/** Non-zero amounts by card ID, named and sorted by name (id breaks ties). */
export function namedAmounts(byId: Map<string, Cents> | undefined, names: Map<string, string>) {
  return [...(byId ?? [])]
    .filter(([, cents]) => cents !== 0)
    .map(([id, cents]) => ({ id, cents, name: names.get(id) ?? "A card" }))
    .sort(byName);
}

/** Non-zero amounts by ID, named and sorted largest first (name breaks ties). */
export function namedAmountsLargestFirst(
  byId: Map<string, Cents>,
  names: Map<string, string>,
  unknown: string
) {
  return [...byId]
    .filter(([, cents]) => cents !== 0)
    .map(([id, cents]) => ({ id, cents, name: names.get(id) ?? unknown }))
    .sort((a, b) => b.cents - a.cents || byName(a, b));
}

export interface EnvelopeChoice {
  envelope: Envelope;
  label: string;
}

export interface EnvelopeChoiceGroup {
  label: string;
  choices: EnvelopeChoice[];
}

/** The permitted envelopes by group: Card Payments, each category group, Ungrouped, Retired. Unassigned is left to the field. */
export function groupEnvelopeChoices(
  permitted: Envelope[],
  list: CategoryList,
  accounts: AccountRow[]
): EnvelopeChoiceGroup[] {
  const offered = new Set(permitted.map(envelopeKey));
  const offeredOf = (choices: EnvelopeChoice[]) =>
    choices.filter((choice) => offered.has(envelopeKey(choice.envelope)));
  const categoryChoices = (categories: CategoryRow[]) =>
    offeredOf(
      categories.map((category) => ({
        envelope: { kind: "category", id: category.id },
        label: category.name,
      }))
    );
  const cardChoices = offeredOf(
    accounts.filter(isCreditCard).map((card) => ({
      envelope: cardPaymentEnvelope(card.id),
      label: `Card Payment · ${card.name}${card.retired ? " (retired)" : ""}`,
    }))
  );
  return [
    { label: "Card Payments", choices: cardChoices },
    ...list.groups.map((group) => ({
      label: group.name,
      choices: categoryChoices(group.categories),
    })),
    { label: "Ungrouped", choices: categoryChoices(list.ungrouped) },
    { label: "Retired", choices: categoryChoices(list.retiredCategories) },
  ].filter((group) => group.choices.length > 0);
}
