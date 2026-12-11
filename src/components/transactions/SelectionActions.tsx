import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/app/Button";
import { undoToast } from "@/components/app/withUndo";
import { Combobox } from "@/components/app/Combobox";
import {
  categoryComboboxChoices,
  categoryIdOf,
  groupCategoryChoices,
  type CategoryChoiceGroup,
} from "@/components/transactions/CategorySelect";
import type { AccountRow } from "@/lib/accounts/projection";
import { categoryChoicesForAll } from "@/lib/categories/choices";
import type { CategoryList } from "@/lib/categories/projection";
import type { Actor } from "@/lib/commands/accounts";
import {
  changeTransactionsCategory,
  markOwedAgain,
  markPaidBack,
} from "@/lib/commands/transactions";
import type { BulkResult } from "@/lib/commands/bulk";
import { isTransaction, type ListRow } from "@/lib/transactions/filter";
import { removeRowsWithUndo, reportFailures } from "./removeRowsWithUndo";
import { isOpenOutOfPocket } from "@/lib/transactions/owed";
import type { TransactionRow } from "@/lib/transactions/projection";
import { countOf, errorMessage } from "@/lib/utils";

/** The categories every selected transaction can use, by group. */
function categoriesFittingAll(
  list: CategoryList,
  selected: TransactionRow[],
  accountsById: Map<string, AccountRow>
): CategoryChoiceGroup[] {
  const records = selected.flatMap((transaction) => {
    const account = accountsById.get(transaction.accountId);
    return account ? [{ account, current: transaction.categoryId }] : [];
  });
  if (records.length < selected.length) return [];
  return groupCategoryChoices(list, categoryChoicesForAll(list, records));
}

interface SelectionActionsProps {
  actor: Actor;
  /** The selected transactions and transfers still shown. */
  selected: ListRow[];
  accountsById: Map<string, AccountRow>;
  categories: CategoryList | undefined;
  onDone: () => void;
}

/** What can be done to the selected rows: change their category, mark them paid back, or remove them. */
export function SelectionActions({
  actor,
  selected,
  accountsById,
  categories,
  onDone,
}: SelectionActionsProps) {
  const [acting, startActing] = useTransition();
  // Transfers and corrections carry an envelope, not a category; Change category skips them.
  const transactions = selected.filter(isTransaction);
  const transactionIds = transactions.map((transaction) => transaction.id);

  const runBulk = (
    command: () => Promise<BulkResult>,
    onChanged: (result: BulkResult) => void,
    alreadyMessage: string
  ) =>
    startActing(async () => {
      try {
        const result = await command();
        reportFailures(result, selected);
        if (result.changed.length > 0) onChanged(result);
        else if (result.failed.length === 0) toast.info(alreadyMessage);
        // Kept when nothing could change, so the member can retry.
        if (result.changed.length > 0 || result.failed.length === 0) onDone();
      } catch (caught) {
        toast.error(errorMessage(caught, "Couldn't change the transactions."));
      }
    });

  const changeCategory = (value: string) =>
    runBulk(
      () => changeTransactionsCategory(actor, transactionIds, categoryIdOf(value)),
      (result) =>
        toast.success(
          `Changed the category of ${countOf(result.changed.length, "transaction", "transactions")}`
        ),
      "They're already in that category."
    );

  const remove = () =>
    startActing(async () => {
      if (await removeRowsWithUndo(actor, selected)) onDone();
    });

  const payBack = () =>
    runBulk(
      () => markPaidBack(actor, transactionIds),
      (result) =>
        undoToast(
          `Marked ${countOf(result.changed.length, "expense", "expenses")} paid back`,
          () =>
            void markOwedAgain(actor, result.changed).then(
              (owed) => reportFailures(owed, selected),
              (caught: unknown) =>
                toast.error(errorMessage(caught, "Couldn't mark them owed again."))
            )
        ),
      "They're already paid back."
    );
  const allOwed =
    selected.length > 0 &&
    transactions.length === selected.length &&
    transactions.every(isOpenOutOfPocket);

  const choices = categories ? categoriesFittingAll(categories, transactions, accountsById) : [];

  return (
    <div
      role="toolbar"
      aria-label="Selected transactions"
      className="flex h-[var(--tab-bar-height)] items-center gap-2 px-4"
    >
      {/* Holds no value, so no row is checked and the trigger always reads Category. */}
      <Combobox
        aria-label="Change category"
        className="min-w-0 flex-1"
        disabled={acting || transactions.length === 0}
        value=""
        onValueChange={changeCategory}
        {...categoryComboboxChoices(choices)}
      >
        <span className="truncate">Category</span>
      </Combobox>
      {allOwed && (
        <Button variant="secondary" disabled={acting} onClick={payBack}>
          Mark paid back
        </Button>
      )}
      <Button variant="destructive" disabled={acting || selected.length === 0} onClick={remove}>
        Remove
      </Button>
    </div>
  );
}
