import type { Cents } from "@/lib/currency";
import type { TransactionType } from "./events";

/** The new-entry choice for Move money; a UI value only, never stored. */
export const MOVE_DIRECTION = "move";

/** What a new entry is: Expense, Income or Move money. */
export type EntryDirection = TransactionType | typeof MOVE_DIRECTION;

/** A transfer moves money between accounts; an allocation, between categories in one account. */
export type MoveType = "accounts" | "categories";

/** A new record before it is saved: what it is and the amount typed so far. */
export interface NewEntry {
  direction: EntryDirection;
  moveType: MoveType;
  amount: Cents | undefined;
}

/** Every switch keeps the rest, so the amount typed follows it. */
export const nextEntry = (entry: NewEntry, change: Partial<NewEntry>): NewEntry => ({
  ...entry,
  ...change,
});
