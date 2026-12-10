import { beforeEach, describe, expect, it } from "vitest";
import { listAccounts, listRetiredAccounts, type AccountRow } from "@/lib/accounts/projection";
import { categoryProblem } from "@/lib/categories/choices";
import { categoriesInUse, readCategoryList, type CategoryRow } from "@/lib/categories/projection";
import { parsePHP } from "@/lib/currency";
import { resetLocalDatabase } from "@/lib/dexie/reset";
import { transactionAccountProblem } from "@/lib/transactions/choices";
import { getTransaction, type TransactionRow } from "@/lib/transactions/projection";
import { retireOnAnotherDevice } from "@/test/anotherDevice";
import { HOUSEHOLD } from "@/test/events";
import { createAccount, editAccount, retireAccount } from "./accounts";
import { createCategory, createGroup } from "./categories";
import { addTransaction, editTransaction } from "./transactions";

const MEMBER = { householdId: HOUSEHOLD, userId: "user-a" };

/**
 * Household and Personal accounts, a retired one, a card with its Paying
 * Account, a retired card left behind in Wallet, and categories in use and
 * retired of both visibilities. `before` records what must exist before the
 * retirements.
 */
async function world<T>(before: (ids: Record<string, string>) => Promise<T>) {
  const account = async (name: string, input: Record<string, unknown> = {}) =>
    (
      await createAccount(MEMBER, {
        name,
        type: "bank",
        startingBalanceCents: parsePHP("0"),
        ...input,
      })
    ).id;
  const ids: Record<string, string> = {};
  ids.bank = await account("Bank");
  ids.wallet = await account("Wallet", { type: "e_wallet" });
  ids.oldBank = await account("Old bank");
  ids.savings = await account("Savings", { visibility: "personal" });
  ids.visa = await account("Visa", { type: "credit_card", payingAccountId: ids.bank });
  ids.amex = await account("Amex", { type: "credit_card", payingAccountId: ids.wallet });
  ids.ownCard = await account("Own card", {
    type: "credit_card",
    payingAccountId: ids.savings,
    visibility: "personal",
  });
  const food = await createGroup(MEMBER, { name: "Food" });
  const mine = await createGroup(MEMBER, { name: "Mine", visibility: "personal" });
  const category = async (name: string, groupId: string) =>
    (await createCategory(MEMBER, { name, groupId })).id;
  ids.groceries = await category("Groceries", food.id);
  ids.dining = await category("Dining", food.id);
  ids.travel = await category("Travel", mine.id);
  ids.hobbies = await category("Hobbies", mine.id);

  const recorded = await before(ids);

  await editAccount(MEMBER, ids.amex, {
    name: "Amex",
    type: "credit_card",
    startingBalanceCents: parsePHP("0"),
    payingAccountId: ids.bank,
  });
  await retireAccount(MEMBER, ids.amex);
  await retireAccount(MEMBER, ids.oldBank);
  await retireOnAnotherDevice(MEMBER, ids.dining);
  await retireOnAnotherDevice(MEMBER, ids.hobbies);

  const accounts: AccountRow[] = [...(await listAccounts()), ...(await listRetiredAccounts())];
  const list = await readCategoryList();
  const categories: CategoryRow[] = [...categoriesInUse(list), ...list.retiredCategories];
  return { ids, accounts, categories, recorded };
}

/** The command succeeds exactly when the predicate finds no problem, and refuses with its message. */
async function expectOutcome(command: Promise<unknown>, problem: string | null) {
  if (problem === null) await expect(command).resolves.not.toThrow();
  else await expect(command).rejects.toThrow(problem);
}

const entry = (accountId: string, categoryId: string | null) => ({
  date: "2026-10-12",
  type: "expense",
  amountCents: parsePHP("100"),
  accountId,
  categoryId,
  description: "Lunch",
});

/** The details as the member would send them, keeping the card's usual Paying Account. */
const edited = (transaction: TransactionRow) => ({ ...transaction, payingAccountId: undefined });

beforeEach(async () => {
  await resetLocalDatabase();
});

describe("transactions", () => {
  it("records a new one exactly on the accounts and categories offered", async () => {
    const { accounts, categories } = await world(async () => null);

    for (const account of accounts) {
      await expectOutcome(
        addTransaction(MEMBER, entry(account.id, null)),
        transactionAccountProblem(account)
      );
      if (transactionAccountProblem(account) !== null) continue;
      for (const category of categories) {
        await expectOutcome(
          addTransaction(MEMBER, entry(account.id, category.id)),
          categoryProblem(category, account, null)
        );
      }
    }
  });

  it("edits one onto exactly the accounts and categories offered, keeping its retired ones", async () => {
    const { ids, accounts, categories, recorded } = await world(async (ids) => {
      // One transaction per candidate, recorded before Dining and Old bank are retired.
      const pool = async (input: ReturnType<typeof entry> & { paidByUserId?: string }) => {
        const byCandidate = new Map<string, string>();
        for (const id of Object.values(ids)) {
          byCandidate.set(id, (await addTransaction(MEMBER, input)).id);
        }
        return byCandidate;
      };
      return {
        onDining: await pool(entry(ids.bank ?? "", ids.dining ?? null)),
        owed: await pool({ ...entry(ids.oldBank ?? "", null), paidByUserId: MEMBER.userId }),
      };
    });
    const recordedFor = async (pool: Map<string, string>, candidateId: string) => {
      const transaction = await getTransaction(pool.get(candidateId) ?? "");
      if (!transaction) throw new Error("Not recorded");
      return transaction;
    };
    const bank = accounts.find((account) => account.id === ids.bank);
    const dining = categories.find((category) => category.id === ids.dining);
    if (!bank || !dining) throw new Error("Not in the world");

    for (const account of accounts) {
      const onDining = await recordedFor(recorded.onDining, account.id);
      await expectOutcome(
        editTransaction(MEMBER, onDining.id, { ...edited(onDining), accountId: account.id }),
        transactionAccountProblem(account, onDining) ??
          categoryProblem(dining, account, onDining.categoryId)
      );
      const owed = await recordedFor(recorded.owed, account.id);
      await expectOutcome(
        editTransaction(MEMBER, owed.id, { ...edited(owed), accountId: account.id }),
        transactionAccountProblem(account, owed)
      );
    }
    for (const category of categories) {
      const onDining = await recordedFor(recorded.onDining, category.id);
      await expectOutcome(
        editTransaction(MEMBER, onDining.id, { ...edited(onDining), categoryId: category.id }),
        categoryProblem(category, bank, onDining.categoryId)
      );
    }
  });
});
