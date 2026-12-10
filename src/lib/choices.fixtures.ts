import type { AccountRow } from "@/lib/accounts/projection";
import type { CategoryList, CategoryRow } from "@/lib/categories/projection";
import type { Ownership } from "@/lib/events/ownership";
import { HOUSEHOLD } from "@/test/events";

export const MEMBER_ID = "user-a";
export const HOUSEHOLD_OWNED: Ownership = { visibility: "household", ownerUserId: null };
export const PERSONAL_OWNED: Ownership = { visibility: "personal", ownerUserId: MEMBER_ID };

const account = (
  id: string,
  name: string,
  owned: Ownership,
  overrides: Partial<AccountRow> = {}
): AccountRow => ({
  id,
  householdId: HOUSEHOLD,
  name,
  type: "bank",
  startingBalanceCents: 0 as AccountRow["startingBalanceCents"],
  payingAccountId: null,
  retired: false,
  ...owned,
  ...overrides,
});

export const bank = account("bank", "Bank", HOUSEHOLD_OWNED);
export const wallet = account("wallet", "Wallet", HOUSEHOLD_OWNED, { type: "e_wallet" });
export const oldBank = account("old-bank", "Old bank", HOUSEHOLD_OWNED, { retired: true });
export const savings = account("savings", "Savings", PERSONAL_OWNED);
/** Paid from Bank. */
export const visa = account("visa", "Visa", HOUSEHOLD_OWNED, {
  type: "credit_card",
  payingAccountId: bank.id,
});
/** Left behind in Wallet: it is now paid from Bank. */
export const amex = account("amex", "Amex", HOUSEHOLD_OWNED, {
  type: "credit_card",
  payingAccountId: bank.id,
  retired: true,
});
export const ownCard = account("own-card", "Own card", PERSONAL_OWNED, {
  type: "credit_card",
  payingAccountId: savings.id,
});

export const ACCOUNTS = [bank, wallet, oldBank, savings, visa, amex, ownCard];

const category = (
  id: string,
  name: string,
  owned: Ownership,
  overrides: Partial<CategoryRow> = {}
): CategoryRow => ({
  id,
  householdId: HOUSEHOLD,
  name,
  groupId: owned.visibility === "household" ? "food" : "mine",
  retired: false,
  ...owned,
  ...overrides,
});

export const groceries = category("groceries", "Groceries", HOUSEHOLD_OWNED);
export const dining = category("dining", "Dining", HOUSEHOLD_OWNED, { retired: true });
export const travel = category("travel", "Travel", PERSONAL_OWNED);
export const hobbies = category("hobbies", "Hobbies", PERSONAL_OWNED, { retired: true });

export const CATEGORIES: CategoryList = {
  groups: [
    {
      id: "food",
      householdId: HOUSEHOLD,
      name: "Food",
      retired: false,
      ...HOUSEHOLD_OWNED,
      categories: [groceries],
    },
    {
      id: "mine",
      householdId: HOUSEHOLD,
      name: "Mine",
      retired: false,
      ...PERSONAL_OWNED,
      categories: [travel],
    },
  ],
  ungrouped: [],
  retiredGroups: [],
  retiredCategories: [
    { ...dining, group: null },
    { ...hobbies, group: null },
  ],
};
