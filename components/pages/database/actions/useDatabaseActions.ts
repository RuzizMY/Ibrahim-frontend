"use client";

import type { Database, DatabaseAction, DbActionTarget, DbMutation } from "@/lib/api";
import { useRestoreRows, useRunDatabaseAction } from "@/hooks/api";
import { actionResultMessage } from "@/lib/page-database/mutations";
import { errorMessage } from "../errors";
import { useToast } from "../toast";

/**
 * The actions endpoint wrapped for UI use: results and errors become toasts,
 * archives get an Undo that restores each row page from the trash.
 * `quiet` skips the success toast for single-row quick actions, whose effect
 * is already visible through the optimistic cache update.
 */
export function useDatabaseActions(database: Pick<Database, "id">) {
  const run = useRunDatabaseAction();
  const restore = useRestoreRows(database.id);
  const toast = useToast();

  const exec = async (action: DatabaseAction, quiet = false) => {
    try {
      const result = await run.mutateAsync({ databaseId: database.id, action });
      if (!quiet) toast.show(actionResultMessage(result));
      return result;
    } catch (err) {
      toast.show(errorMessage(err), { tone: "error" });
      return undefined;
    }
  };

  return {
    pending: run.isPending,
    update: (target: DbActionTarget, set: DbMutation[], opts?: { quiet?: boolean }) =>
      exec({ type: "updateRows", target, set }, opts?.quiet),
    duplicate: (target: DbActionTarget) => exec({ type: "duplicateRows", target }),
    archive: async (target: DbActionTarget) => {
      const result = await exec({ type: "archiveRows", target }, true);
      if (result?.type === "archiveRows") {
        toast.show(actionResultMessage(result), {
          undo: () =>
            restore.mutate(result.rowIds, {
              onSuccess: () => toast.show(`Restored ${result.rowIds.length === 1 ? "1 row" : `${result.rowIds.length} rows`}`),
              onError: (err) => toast.show(errorMessage(err), { tone: "error" }),
            }),
        });
      }
      return result;
    },
    copyLink: async (rowId: string) => {
      try {
        await navigator.clipboard.writeText(`${window.location.origin}/pages/${rowId}`);
        toast.show("Link copied");
      } catch {
        toast.show("Could not copy the link", { tone: "error" });
      }
    },
  };
}
