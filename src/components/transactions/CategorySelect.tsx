import { Combobox, type ComboboxGroup } from "@/components/app/Combobox";
import type { AccountRow } from "@/lib/accounts/projection";
import { categoryChoices } from "@/lib/categories/choices";
import type { CategoryList, CategoryRow } from "@/lib/categories/projection";

export const UNASSIGNED = "unassigned";

export interface CategoryChoiceGroup {
  label: string;
  categories: CategoryRow[];
}

/** The permitted categories by group, then the retired ones; a group with none is left out. */
export function groupCategoryChoices(
  list: CategoryList,
  permitted: CategoryRow[]
): CategoryChoiceGroup[] {
  const offered = new Set(permitted.map((category) => category.id));
  const offeredOf = (categories: CategoryRow[]) =>
    categories.filter((category) => offered.has(category.id));
  return [
    ...list.groups.map((group) => ({ label: group.name, categories: offeredOf(group.categories) })),
    { label: "Ungrouped", categories: offeredOf(list.ungrouped) },
    { label: "Retired", categories: offeredOf(list.retiredCategories) },
  ].filter((group) => group.categories.length > 0);
}

/** The categories a record on the account can use, by group; none until there is an account. */
export const categoryChoiceGroups = (
  list: CategoryList,
  account: AccountRow | undefined,
  currentId: string | null
) => groupCategoryChoices(list, account ? categoryChoices(list, account, currentId) : []);

/** The Combobox props for category choices; an empty field is Unassigned. */
export const categoryComboboxChoices = (choices: CategoryChoiceGroup[]) => ({
  empty: { value: UNASSIGNED, label: "Unassigned" },
  groups: choices.map((group): ComboboxGroup => ({
    label: group.label,
    options: group.categories.map((category) => ({ value: category.id, label: category.name })),
  })),
});

/** A combobox value back to a category id; null for Unassigned. */
export const categoryIdOf = (value: string): string | null => (value === UNASSIGNED ? null : value);

export const isCategoryChoice = (choices: CategoryChoiceGroup[], id: string | null) =>
  choices.some((group) => group.categories.some((category) => category.id === id));

/** The select's value for a category id: UNASSIGNED when it isn't among the choices. */
export const shownCategory = (choices: CategoryChoiceGroup[], id: string | null) =>
  id !== null && isCategoryChoice(choices, id) ? id : UNASSIGNED;

/**
 * The choices by group; an empty field is Unassigned. `value` is a category id or UNASSIGNED.
 * Inside a `Field`, spread its control props onto it.
 */
export function CategorySelect({
  choices,
  ...combobox
}: {
  id: string;
  "aria-describedby"?: string;
  "aria-invalid"?: true;
  name?: string;
  choices: CategoryChoiceGroup[];
  value: string;
  onValueChange: (value: string) => void;
}) {
  return <Combobox {...combobox} className="w-full" {...categoryComboboxChoices(choices)} />;
}
