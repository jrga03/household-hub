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
import { addTransfer, editTransfer } from "./transfers";
import { addAllocation, editAllocation } from "./allocations";
import {
  allocationAccountProblem,
  allocationEnvelopeProblem,
  envelopeCandidates,
} from "@/lib/allocations/choices";
import { cardPaymentEnvelope, UNASSIGNED_ENVELOPE, type Envelope } from "@/lib/allocations/events";
import { getAllocation } from "@/lib/allocations/projection";
import {
  transferEnvelopeProblem,
  transferFromProblem,
  transferToProblem,
} from "@/lib/transfers/choices";
import { getTransfer } from "@/lib/transfers/projection";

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
  return { ids, accounts, categories, rows: { categories, accounts }, recorded };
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

const firstProblem = (...problems: (string | null)[]) =>
  problems.find((problem) => problem !== null) ?? null;

/** Every envelope the world can name, known before anything is retired. */
const envelopesOf = (ids: Record<string, string>): Envelope[] => [
  UNASSIGNED_ENVELOPE,
  ...["groceries", "dining", "travel", "hobbies"].map((name): Envelope => ({
    kind: "category",
    id: ids[name] ?? "",
  })),
  ...["visa", "amex", "ownCard"].map((name) => cardPaymentEnvelope(ids[name] ?? "")),
];

/** Records one per candidate key, so each edit starts from the same record. */
async function poolOf(keys: string[], record: () => Promise<{ id: string }>) {
  const pool = new Map<string, string>();
  for (const key of keys) pool.set(key, (await record()).id);
  return (key: string) => pool.get(key) ?? "";
}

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

describe("transfers", () => {
  const transferOf = (
    fromAccountId: string,
    toAccountId: string,
    fromEnvelope: Envelope,
    toEnvelope: Envelope
  ) => ({
    date: "2026-10-12",
    amountCents: parsePHP("100"),
    fromAccountId,
    toAccountId,
    fromEnvelope,
    toEnvelope,
  });

  it("records a new one exactly between the accounts and envelopes offered", async () => {
    const { ids, accounts, rows } = await world(async () => null);
    const byId = (id: string | undefined) => accounts.find((account) => account.id === id);
    const bank = byId(ids.bank);
    if (!bank) throw new Error("No Bank");

    for (const from of accounts) {
      for (const to of accounts) {
        // The details check refuses this before any choice is checked.
        if (from.id === to.id) continue;
        const accountProblem = firstProblem(transferFromProblem(from), transferToProblem(to, from));
        const envelopes =
          accountProblem === null ? envelopeCandidates(rows) : [UNASSIGNED_ENVELOPE];
        for (const fromEnvelope of envelopes) {
          for (const toEnvelope of envelopes) {
            const ends = { from, to, fromEnvelope };
            await expectOutcome(
              addTransfer(MEMBER, transferOf(from.id, to.id, fromEnvelope, toEnvelope)),
              firstProblem(
                accountProblem,
                transferEnvelopeProblem("from", fromEnvelope, ends, rows),
                transferEnvelopeProblem("to", toEnvelope, ends, rows)
              )
            );
          }
        }
      }
    }
  });

  it("edits one onto exactly the accounts and envelopes offered, keeping its retired ones", async () => {
    const { ids, accounts, rows, recorded } = await world(async (ids) => {
      const keys = [...envelopesOf(ids), ...Object.values(ids)].map((value) =>
        JSON.stringify(typeof value === "string" ? value : value)
      );
      const dining: Envelope = { kind: "category", id: ids.dining ?? "" };
      const record = () =>
        addTransfer(MEMBER, transferOf(ids.bank ?? "", ids.wallet ?? "", dining, dining));
      return {
        fromEnvelope: await poolOf(keys, record),
        toEnvelope: await poolOf(keys, record),
        bothEnvelopes: await poolOf(keys, record),
        fromAccount: await poolOf(keys, record),
        toAccount: await poolOf(keys, record),
      };
    });
    const recordedIn = async (pool: (key: string) => string, key: string) => {
      const transfer = await getTransfer(pool(key));
      if (!transfer) throw new Error("Not recorded");
      return transfer;
    };
    const byId = (id: string) => accounts.find((account) => account.id === id);
    const outcome = async (
      pool: (key: string) => string,
      key: string,
      change: (
        transfer: Awaited<ReturnType<typeof recordedIn>>
      ) => Parameters<typeof editTransfer>[2]
    ) => {
      const transfer = await recordedIn(pool, key);
      const edited = change(transfer);
      const from = byId(edited.fromAccountId);
      const to = byId(edited.toAccountId);
      if (!from || !to) throw new Error("No account");
      const ends = { from, to, fromEnvelope: edited.fromEnvelope };
      await expectOutcome(
        editTransfer(MEMBER, transfer.id, edited),
        firstProblem(
          transferFromProblem(from, transfer),
          transferToProblem(to, from, transfer),
          transferEnvelopeProblem("from", edited.fromEnvelope, ends, rows, transfer),
          transferEnvelopeProblem("to", edited.toEnvelope, ends, rows, transfer)
        )
      );
    };

    for (const envelope of envelopesOf(ids)) {
      const key = JSON.stringify(envelope);
      await outcome(recorded.fromEnvelope, key, (transfer) => ({
        ...transfer,
        fromEnvelope: envelope,
      }));
      await outcome(recorded.toEnvelope, key, (transfer) => ({
        ...transfer,
        toEnvelope: envelope,
      }));
      await outcome(recorded.bothEnvelopes, key, (transfer) => ({
        ...transfer,
        fromEnvelope: envelope,
        toEnvelope: envelope,
      }));
    }
    for (const account of accounts) {
      const key = JSON.stringify(account.id);
      await outcome(recorded.fromAccount, key, (transfer) => ({
        ...transfer,
        fromAccountId: account.id,
      }));
      await outcome(recorded.toAccount, key, (transfer) => ({
        ...transfer,
        toAccountId: account.id,
      }));
    }
  });

  it("saves a new amount on a transfer whose category was retired since", async () => {
    const { recorded } = await world(async (ids) => {
      const dining: Envelope = { kind: "category", id: ids.dining ?? "" };
      return addTransfer(MEMBER, transferOf(ids.bank ?? "", ids.wallet ?? "", dining, dining));
    });
    const transfer = await getTransfer(recorded.id);
    if (!transfer) throw new Error("Not recorded");

    await editTransfer(MEMBER, transfer.id, { ...transfer, amountCents: parsePHP("250") });

    expect(await getTransfer(transfer.id)).toMatchObject({ amountCents: parsePHP("250") });
  });
});

describe("allocations", () => {
  const allocationOf = (accountId: string, from: Envelope, to: Envelope) => ({
    date: "2026-10-12",
    accountId,
    from,
    to,
    amountCents: parsePHP("100"),
  });

  it("records a new one exactly in the accounts and envelopes offered", async () => {
    const { accounts, rows } = await world(async () => null);

    for (const account of accounts) {
      const accountProblem = allocationAccountProblem(account);
      const envelopes = accountProblem === null ? envelopeCandidates(rows) : [UNASSIGNED_ENVELOPE];
      for (const from of envelopes) {
        for (const to of envelopes) {
          if (JSON.stringify(from) === JSON.stringify(to)) continue;
          await expectOutcome(
            addAllocation(MEMBER, allocationOf(account.id, from, to)),
            firstProblem(
              accountProblem,
              allocationEnvelopeProblem("from", from, account, rows),
              allocationEnvelopeProblem("to", to, account, rows)
            )
          );
        }
      }
    }
  });

  it("edits one onto exactly the accounts and envelopes offered, keeping its retired destination", async () => {
    const { ids, accounts, rows, recorded } = await world(async (ids) => {
      const keys = [...envelopesOf(ids), ...Object.values(ids)].map((value) =>
        JSON.stringify(value)
      );
      const dining: Envelope = { kind: "category", id: ids.dining ?? "" };
      const groceries: Envelope = { kind: "category", id: ids.groceries ?? "" };
      const record = () => addAllocation(MEMBER, allocationOf(ids.bank ?? "", groceries, dining));
      return {
        from: await poolOf(keys, record),
        to: await poolOf(keys, record),
        account: await poolOf(keys, record),
      };
    });
    const outcome = async (
      pool: (key: string) => string,
      key: string,
      change: (input: ReturnType<typeof allocationOf>) => ReturnType<typeof allocationOf>
    ) => {
      const allocation = await getAllocation(pool(key));
      const edited =
        allocation && change(allocationOf(allocation.accountId, allocation.from, allocation.to));
      const account = accounts.find((row) => row.id === edited?.accountId);
      if (!allocation || !edited || !account) throw new Error("Not recorded");
      if (JSON.stringify(edited.from) === JSON.stringify(edited.to)) return;
      await expectOutcome(
        editAllocation(MEMBER, allocation.id, edited),
        firstProblem(
          allocationAccountProblem(account, allocation),
          allocationEnvelopeProblem("from", edited.from, account, rows),
          allocationEnvelopeProblem("to", edited.to, account, rows, allocation)
        )
      );
    };

    for (const envelope of envelopesOf(ids)) {
      const key = JSON.stringify(envelope);
      await outcome(recorded.from, key, (input) => ({ ...input, from: envelope }));
      await outcome(recorded.to, key, (input) => ({ ...input, to: envelope }));
    }
    for (const account of accounts) {
      await outcome(recorded.account, JSON.stringify(account.id), (input) => ({
        ...input,
        accountId: account.id,
      }));
    }
  });
});
