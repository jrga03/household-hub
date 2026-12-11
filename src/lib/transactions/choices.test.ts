import { describe, expect, it } from "vitest";
import {
  ACCOUNTS,
  bank,
  dining,
  groceries,
  HOUSEHOLD_OWNED,
  MEMBER_ID,
  oldBank,
  savings,
  travel,
  visa,
  wallet,
} from "@/lib/choices.fixtures";
import { AMOUNT_PROBLEM, parsePHP } from "@/lib/currency";
import {
  newTransactionProblem,
  outOfPocketProblem,
  transactionAccountChoices,
  transactionAccountProblem,
} from "./choices";

const MOVE_TO_HOUSEHOLD =
  "Choose a Household account. To move it to a Personal one, remove it and add it there.";
const NOT_OUT_OF_POCKET = "Choose a Household account that isn't a credit card.";

const onBank = { accountId: bank.id, ...HOUSEHOLD_OWNED, paidByUserId: null };
const owedOnOldBank = { accountId: oldBank.id, ...HOUSEHOLD_OWNED, paidByUserId: MEMBER_ID };

describe("transactionAccountProblem", () => {
  it.each([
    ["a new one on an account in use", bank, undefined, null],
    [
      "a new one on a retired account",
      oldBank,
      undefined,
      "Old bank is retired. Choose one in use.",
    ],
    ["a new one on a card", visa, undefined, null],
    ["an edit to another account of its visibility", wallet, onBank, null],
    ["an edit to another visibility", savings, onBank, MOVE_TO_HOUSEHOLD],
    ["an edit to a retired account", oldBank, onBank, "Old bank is retired. Choose one in use."],
    ["an edit keeping its retired account", oldBank, owedOnOldBank, null],
    ["an out-of-pocket edit to a card", visa, owedOnOldBank, NOT_OUT_OF_POCKET],
    ["an out-of-pocket edit to a Personal account", savings, owedOnOldBank, NOT_OUT_OF_POCKET],
    ["an out-of-pocket edit to a Household bank", bank, owedOnOldBank, null],
  ])("%s", (_case, account, transaction, problem) => {
    expect(transactionAccountProblem(account, transaction)).toBe(problem);
  });
});

describe("outOfPocketProblem", () => {
  it.each([
    [bank, null],
    [visa, NOT_OUT_OF_POCKET],
    [savings, NOT_OUT_OF_POCKET],
  ])("%s", (account, problem) => {
    expect(outOfPocketProblem(account)).toBe(problem);
  });
});

describe("transactionAccountChoices", () => {
  const ids = (rows: { id: string }[]) => rows.map((row) => row.id);

  it("offers a new transaction every account in use", () => {
    expect(ids(transactionAccountChoices(ACCOUNTS))).toEqual([
      "bank",
      "wallet",
      "savings",
      "visa",
      "own-card",
    ]);
  });

  it("offers an out-of-pocket edit its own account and those that can pay it back", () => {
    expect(ids(transactionAccountChoices(ACCOUNTS, owedOnOldBank))).toEqual([
      "bank",
      "wallet",
      "old-bank",
    ]);
  });
});

describe("newTransactionProblem", () => {
  const entry = {
    date: "2026-10-12",
    type: "expense",
    amountCents: parsePHP("250"),
    description: "Market",
  };
  const rows = { account: bank, category: groceries, outOfPocket: false };

  it("gives the details with the ids of the rows", () => {
    expect(newTransactionProblem(entry, rows)).toEqual({
      details: {
        ...entry,
        accountId: "bank",
        categoryId: "groceries",
        payingAccountId: null,
        notes: "",
      },
      problem: null,
    });
  });

  it.each([
    ["an amount of zero", { amountCents: parsePHP("0") }, {}, "details", AMOUNT_PROBLEM],
    ["a blank description", { description: "   " }, {}, "description", "Add a description."],
    [
      "a retired account",
      {},
      { account: oldBank },
      "account",
      "Old bank is retired. Choose one in use.",
    ],
    [
      "a retired category",
      {},
      { category: dining },
      "category",
      "Dining is retired. Choose one in use.",
    ],
    [
      "a category of another visibility",
      {},
      { category: travel },
      "category",
      "Choose a Household category for Bank.",
    ],
    [
      "another member's Personal category",
      {},
      { account: savings, category: { ...travel, ownerUserId: "user-b" } },
      "category",
      "Choose a Personal category for Savings.",
    ],
    [
      "out-of-pocket income",
      { type: "income" },
      { category: null, outOfPocket: true },
      "outOfPocketType",
      "Only an expense can be out-of-pocket.",
    ],
    [
      "an out-of-pocket card",
      {},
      { account: visa, outOfPocket: true },
      "outOfPocketAccount",
      NOT_OUT_OF_POCKET,
    ],
    [
      "an out-of-pocket Personal account, before its category",
      {},
      { account: savings, outOfPocket: true },
      "outOfPocketAccount",
      NOT_OUT_OF_POCKET,
    ],
  ] as const)("refuses %s", (_case, entryChange, rowsChange, kind, message) => {
    const { details, problem } = newTransactionProblem(
      { ...entry, ...entryChange },
      { ...rows, ...rowsChange }
    );

    expect(details).toBeNull();
    expect(problem).toEqual({ kind, message });
  });

  it.each([
    ["income in Unassigned", { type: "income" }, { category: null }],
    ["an out-of-pocket expense on a Household bank", {}, { outOfPocket: true }],
    ["a Personal category on a Personal account", {}, { account: savings, category: travel }],
  ] as const)("permits %s", (_case, entryChange, rowsChange) => {
    expect(
      newTransactionProblem({ ...entry, ...entryChange }, { ...rows, ...rowsChange }).problem
    ).toBeNull();
  });
});
