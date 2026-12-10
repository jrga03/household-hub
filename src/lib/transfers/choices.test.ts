import { describe, expect, it } from "vitest";
import { envelopeRowsOf } from "@/lib/allocations/choices";
import { cardPaymentEnvelope, UNASSIGNED_ENVELOPE, type Envelope } from "@/lib/allocations/events";
import {
  ACCOUNTS,
  amex,
  bank,
  CATEGORIES,
  dining,
  groceries,
  HOUSEHOLD_OWNED,
  oldBank,
  savings,
  visa,
  wallet,
} from "@/lib/choices.fixtures";
import {
  transferEnvelopeChoices,
  transferEnvelopeProblem,
  transferFromProblem,
  transferToChoices,
  transferToProblem,
} from "./choices";

const rows = envelopeRowsOf(CATEGORIES, ACCOUNTS);
const category = (id: string): Envelope => ({ kind: "category", id });
const onDining = {
  fromAccountId: bank.id,
  toAccountId: wallet.id,
  fromEnvelope: category(dining.id),
  toEnvelope: category(dining.id),
  ...HOUSEHOLD_OWNED,
};
const OUT_OF_CARD =
  "Money can't be transferred out of a credit card. Record a cash advance as a card expense plus income.";

describe("transfer accounts", () => {
  it.each([
    ["from an account in use", bank, undefined, null],
    ["from a card", visa, undefined, OUT_OF_CARD],
    ["from a retired account", oldBank, undefined, "Old bank is retired. Choose one in use."],
    [
      "an edit from another visibility",
      savings,
      onDining,
      "Choose a Household account. To move it to a Personal one, remove it and add it there.",
    ],
  ])("%s", (_case, account, transfer, problem) => {
    expect(transferFromProblem(account, transfer)).toBe(problem);
  });

  it.each([
    ["to another account in use", wallet, undefined, null],
    ["to the same account", bank, undefined, "Choose two different accounts."],
    [
      "to another visibility",
      savings,
      undefined,
      "Choose an account seen by the same people as Bank.",
    ],
    ["to a card, which pays it", visa, undefined, null],
  ])("%s", (_case, account, transfer, problem) => {
    expect(transferToProblem(account, bank, transfer)).toBe(problem);
  });

  it("offers a card only as the transfer's own destination", () => {
    expect(transferToChoices(ACCOUNTS, bank).map((account) => account.id)).toEqual(["wallet"]);
  });
});

describe("transferEnvelopeProblem", () => {
  const bankToWallet = { from: bank, to: wallet, fromEnvelope: UNASSIGNED_ENVELOPE };
  const walletToBank = { from: wallet, to: bank, fromEnvelope: cardPaymentEnvelope(visa.id) };

  it.each([
    ["a category in use", "from", category(groceries.id), bankToWallet, undefined, null],
    [
      "a retired category",
      "from",
      category(dining.id),
      bankToWallet,
      undefined,
      "Dining is retired. Choose one in use.",
    ],
    [
      "the retired category an edit keeps",
      "from",
      category(dining.id),
      bankToWallet,
      onDining,
      null,
    ],
    ["arriving in it too", "to", category(dining.id), bankToWallet, onDining, null],
    [
      "a Card Payment leaving for the card's Paying Account",
      "from",
      cardPaymentEnvelope(visa.id),
      walletToBank,
      undefined,
      null,
    ],
    [
      "a Card Payment leaving for another account",
      "from",
      cardPaymentEnvelope(visa.id),
      bankToWallet,
      undefined,
      "Visa is paid from Bank. Choose a card paid from Wallet.",
    ],
    [
      "Card Payment money arriving elsewhere",
      "to",
      category(groceries.id),
      walletToBank,
      undefined,
      "Money from Visa's Card Payment must arrive in Visa's Card Payment. To use it for something else, move it to Unassigned first.",
    ],
    [
      "a retired card's Card Payment",
      "from",
      cardPaymentEnvelope(amex.id),
      walletToBank,
      undefined,
      "Amex is retired. Choose one in use.",
    ],
    [
      "anything but its Card Payment into a card",
      "from",
      UNASSIGNED_ENVELOPE,
      { from: bank, to: visa, fromEnvelope: UNASSIGNED_ENVELOPE },
      undefined,
      "Pay Visa from its Card Payment.",
    ],
  ] as const)("%s", (_case, side, envelope, ends, transfer, problem) => {
    expect(transferEnvelopeProblem(side, envelope, ends, rows, transfer)).toBe(problem);
  });

  it("offers a card's Card Payment on both sides when the money goes to its Paying Account", () => {
    const offered = cardPaymentEnvelope(visa.id);
    expect(transferEnvelopeChoices("from", walletToBank, rows)).toContainEqual(offered);
    expect(transferEnvelopeChoices("to", walletToBank, rows)).toEqual([offered]);
    expect(transferEnvelopeChoices("from", bankToWallet, rows)).not.toContainEqual(offered);
  });
});
