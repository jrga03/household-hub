import { describe, expect, it } from "vitest";
import {
  ACCOUNTS,
  amex,
  bank,
  CATEGORIES,
  dining,
  groceries,
  HOUSEHOLD_OWNED,
  ownCard,
  savings,
  travel,
  visa,
  wallet,
} from "@/lib/choices.fixtures";
import {
  allocationAccountChoices,
  allocationAccountProblem,
  allocationEnvelopeChoices,
  allocationEnvelopeProblem,
  envelopeRowsOf,
} from "./choices";
import { cardPaymentEnvelope, UNASSIGNED_ENVELOPE, type Envelope } from "./events";

const rows = envelopeRowsOf(CATEGORIES, ACCOUNTS);
const category = (id: string): Envelope => ({ kind: "category", id });
const intoDining = { accountId: bank.id, to: category(dining.id), ...HOUSEHOLD_OWNED };

describe("allocationAccountProblem", () => {
  it.each([
    ["a new one in an account in use", bank, undefined, null],
    [
      "a new one in a card",
      visa,
      undefined,
      "A credit card holds no category money. Move money in its Paying Account.",
    ],
    [
      "an edit to another visibility",
      savings,
      intoDining,
      "Choose a Household account. To move it to a Personal one, remove it and add it there.",
    ],
    ["an edit to another account of its visibility", wallet, intoDining, null],
  ])("%s", (_case, account, allocation, problem) => {
    expect(allocationAccountProblem(account, allocation)).toBe(problem);
  });

  it("offers a new allocation the accounts in use that aren't cards", () => {
    expect(allocationAccountChoices(ACCOUNTS).map((account) => account.id)).toEqual([
      "bank",
      "wallet",
      "savings",
    ]);
  });
});

describe("allocationEnvelopeProblem", () => {
  it.each([
    ["from Unassigned", "from", UNASSIGNED_ENVELOPE, bank, undefined, null],
    ["from a retired category", "from", category(dining.id), bank, undefined, null],
    [
      "from a retired card left behind",
      "from",
      cardPaymentEnvelope(amex.id),
      wallet,
      undefined,
      null,
    ],
    [
      "from another visibility's category",
      "from",
      category(travel.id),
      bank,
      undefined,
      "Choose a Household category for Bank.",
    ],
    [
      "from another visibility's card",
      "from",
      cardPaymentEnvelope(ownCard.id),
      bank,
      undefined,
      "Choose a Household card for Bank.",
    ],
    [
      "into a retired category",
      "to",
      category(dining.id),
      bank,
      undefined,
      "Dining is retired. Choose one in use.",
    ],
    ["into the retired category it keeps", "to", category(dining.id), bank, intoDining, null],
    [
      "into that category from another account",
      "to",
      category(dining.id),
      wallet,
      intoDining,
      "Dining is retired. Choose one in use.",
    ],
    ["into a card paid from here", "to", cardPaymentEnvelope(visa.id), bank, undefined, null],
    [
      "into a card paid elsewhere",
      "to",
      cardPaymentEnvelope(visa.id),
      wallet,
      undefined,
      "Visa is paid from Bank. Choose a card paid from Wallet.",
    ],
    [
      "into a deleted category",
      "to",
      category("gone"),
      bank,
      undefined,
      "That category no longer exists.",
    ],
  ] as const)("%s", (_case, side, envelope, account, allocation, problem) => {
    expect(allocationEnvelopeProblem(side, envelope, account, rows, allocation)).toBe(problem);
  });

  it("offers money out of any envelope the account can hold, retired ones too", () => {
    expect(allocationEnvelopeChoices("from", wallet, rows)).toEqual([
      UNASSIGNED_ENVELOPE,
      category(groceries.id),
      category(dining.id),
      cardPaymentEnvelope(visa.id),
      cardPaymentEnvelope(amex.id),
    ]);
  });

  it("offers money into envelopes in use, and Card Payments of cards paid from here", () => {
    expect(allocationEnvelopeChoices("to", bank, rows)).toEqual([
      UNASSIGNED_ENVELOPE,
      category(groceries.id),
      cardPaymentEnvelope(visa.id),
    ]);
  });
});
