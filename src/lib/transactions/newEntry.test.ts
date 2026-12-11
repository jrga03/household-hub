import { describe, expect, it } from "vitest";
import { parsePHP } from "@/lib/currency";
import { MOVE_DIRECTION, nextEntry, type NewEntry } from "./newEntry";

const typed: NewEntry = { direction: "expense", moveType: "accounts", amount: parsePHP("500") };

describe("nextEntry", () => {
  it.each([
    ["expense to income", { direction: "income" }],
    ["expense to move", { direction: MOVE_DIRECTION }],
    ["accounts to categories", { moveType: "categories" }],
  ] as const)("keeps the amount from %s", (_, change) => {
    expect(nextEntry(typed, change)).toEqual({ ...typed, ...change });
  });

  it.each([
    ["income", "move", "expense"],
    ["move", "income", "expense"],
  ] as const)("keeps the amount through %s and %s back to %s", (...directions) => {
    const end = directions.reduce((entry, direction) => nextEntry(entry, { direction }), typed);
    expect(end).toEqual(typed);
  });

  it("keeps the amount through categories and back to accounts", () => {
    const moving = nextEntry(typed, { direction: MOVE_DIRECTION });
    const end = nextEntry(nextEntry(moving, { moveType: "categories" }), { moveType: "accounts" });
    expect(end).toEqual({ ...moving, amount: typed.amount });
  });
});
