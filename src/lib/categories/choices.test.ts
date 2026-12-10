import { describe, expect, it } from "vitest";
import {
  bank,
  CATEGORIES,
  dining,
  groceries,
  hobbies,
  savings,
  travel,
} from "@/lib/choices.fixtures";
import { categoryChoices, categoryChoicesForAll, categoryProblem } from "./choices";

describe("categoryProblem", () => {
  it.each([
    ["an in-use category of the account's visibility", groceries, bank, null, null],
    [
      "a category of another visibility",
      travel,
      bank,
      null,
      "Choose a Household category for Bank.",
    ],
    ["a retired category", dining, bank, null, "Dining is retired. Choose one in use."],
    ["the retired category the record already uses", dining, bank, dining.id, null],
    [
      "a retired category of another visibility the record uses",
      hobbies,
      bank,
      hobbies.id,
      "Choose a Household category for Bank.",
    ],
  ])("%s", (_case, category, account, current, problem) => {
    expect(categoryProblem(category, account, current)).toBe(problem);
  });
});

describe("categoryChoices", () => {
  const ids = (rows: { id: string }[]) => rows.map((row) => row.id);

  it("offers in-use categories of the account's visibility", () => {
    expect(ids(categoryChoices(CATEGORIES, bank, null))).toEqual([groceries.id]);
    expect(ids(categoryChoices(CATEGORIES, savings, null))).toEqual([travel.id]);
  });

  it("keeps the retired category the record already uses, after those in use", () => {
    expect(ids(categoryChoices(CATEGORIES, bank, dining.id))).toEqual([groceries.id, dining.id]);
  });

  it("offers only categories every record can use", () => {
    const records = [
      { account: bank, current: null },
      { account: savings, current: null },
    ];
    expect(categoryChoicesForAll(CATEGORIES, records)).toEqual([]);
  });
});
