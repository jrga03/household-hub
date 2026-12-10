import { describe, expect, it } from "vitest";
import {
  ACCOUNTS,
  bank,
  HOUSEHOLD_OWNED,
  MEMBER_ID,
  oldBank,
  savings,
  visa,
  wallet,
} from "@/lib/choices.fixtures";
import {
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
