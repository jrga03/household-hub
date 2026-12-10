import type { AccountRow } from "@/lib/accounts/projection";
import { retiredProblem } from "@/lib/choices";
import { VISIBILITY_LABELS } from "@/lib/events/ownership";
import { canHoldMoneyIn, categoriesInUse, type CategoryList, type CategoryRow } from "./projection";

/**
 * A record on the account can use a category in use that holds money in the
 * account's visibility (ADR 0005), or the retired one it already uses (`current`).
 */
export function categoryProblem(
  category: CategoryRow,
  account: AccountRow,
  current: string | null
): string | null {
  if (!canHoldMoneyIn(category, account)) {
    return `Choose a ${VISIBILITY_LABELS[account.visibility]} category for ${account.name}.`;
  }
  return retiredProblem(category, category.id === current);
}

interface CategoryUse {
  account: AccountRow;
  current: string | null;
}

/** The categories every record can use, in the Categories screen's order, retired ones last. */
export const categoryChoicesForAll = (list: CategoryList, records: CategoryUse[]) =>
  [...categoriesInUse(list), ...list.retiredCategories].filter((category) =>
    records.every(({ account, current }) => categoryProblem(category, account, current) === null)
  );

export const categoryChoices = (list: CategoryList, account: AccountRow, current: string | null) =>
  categoryChoicesForAll(list, [{ account, current }]);
