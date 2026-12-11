import { useReducer, type ActionDispatch } from "react";
import { AllocationForm } from "@/components/allocations/AllocationForm";
import { SegmentedControl } from "@/components/app/SegmentedControl";
import { useAccounts, useRetiredAccounts } from "@/hooks/useAccounts";
import { useCategoryList } from "@/hooks/useCategories";
import { useAccountMoney } from "@/hooks/useTransactions";
import type { Actor } from "@/lib/commands/accounts";
import type { Cents } from "@/lib/currency";
import {
  MOVE_DIRECTION,
  nextEntry,
  type MoveType,
  type NewEntry,
} from "@/lib/transactions/newEntry";
import { useQuickEntryStore } from "@/stores/quickEntryStore";
import { DirectionChoice } from "./EntryFields";
import { TransactionForm } from "./TransactionForm";
import { TransferForm } from "./TransferForm";

/** Every read the entry forms need, or null until all have arrived. */
export function useEntryData() {
  const accounts = useAccounts();
  const retiredAccounts = useRetiredAccounts();
  const categories = useCategoryList();
  const money = useAccountMoney();
  if (!accounts || !retiredAccounts || !categories || !money) return null;
  return { accounts, retiredAccounts, categories, money };
}

export type EntryData = NonNullable<ReturnType<typeof useEntryData>>;

type EntryDispatch = ActionDispatch<[change: Partial<NewEntry>]>;

/** Held by the dialog, above its sheet, so the title can follow the direction. */
export const useNewEntry = (initial: NewEntry) => useReducer(nextEntry, initial);

const MOVE_TYPES = [
  { value: "accounts", label: "Between accounts" },
  { value: "categories", label: "Between categories" },
] as const satisfies readonly { value: MoveType; label: string }[];

/**
 * A new record: an expense, income or a move between accounts or categories.
 * The switches keep the amount typed; the form under them takes only its own fields.
 */
export function NewEntryForm({
  actor,
  data: { accounts, retiredAccounts, categories, money },
  entry,
  dispatch,
  withDirection,
  initialAccountId,
  onClose,
}: {
  actor: Actor;
  data: EntryData;
  entry: NewEntry;
  dispatch: EntryDispatch;
  /** Offers Expense and Income beside Move money. */
  withDirection: boolean;
  /** Where the entry starts, ahead of the last account used. */
  initialAccountId?: string;
  onClose: () => void;
}) {
  const lastUsedAccountId = useQuickEntryStore((state) => state.lastUsed.accountId);
  const setLastUsed = useQuickEntryStore((state) => state.setLastUsed);
  const body = {
    actor,
    accounts,
    retiredAccounts,
    categories,
    amount: entry.amount,
    onAmountChange: (amount: Cents | undefined) => dispatch({ amount }),
    defaultAccountId: initialAccountId ?? lastUsedAccountId,
    onAdded: (accountId: string) => setLastUsed({ accountId }),
    onClose,
  };
  const { direction, moveType } = entry;

  return (
    <div className="space-y-4">
      {withDirection && (
        <DirectionChoice
          value={direction}
          withMove
          onChange={(next) => dispatch({ direction: next })}
        />
      )}
      {direction === MOVE_DIRECTION && (
        <SegmentedControl<MoveType>
          label="Between accounts or categories"
          options={MOVE_TYPES}
          value={moveType}
          onChange={(next) => dispatch({ moveType: next })}
          className="grid w-full grid-cols-2"
        />
      )}
      {direction !== MOVE_DIRECTION ? (
        <TransactionForm {...body} newType={direction} />
      ) : moveType === "accounts" ? (
        <TransferForm {...body} />
      ) : (
        <AllocationForm {...body} money={money} />
      )}
    </div>
  );
}
