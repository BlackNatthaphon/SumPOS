import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { t } from "../lib/i18n";
import type { Branch } from "../lib/types";
import { Select } from "./ui";

export const useBranches = () =>
  useQuery({ queryKey: ["branches"], queryFn: () => api.get<{ branches: Branch[]; currentId: string | null }>("/branches"), staleTime: 60_000 });

/** Shown only when the shop has more than one open branch. Everything follows the chosen branch. */
export function BranchSwitch() {
  const qc = useQueryClient();
  const { data } = useBranches();
  const change = useMutation({
    mutationFn: (branchId: string) => api.post("/branches/switch", { branchId }),
    // floor, orders, shift, stock, reports… all belong to the branch: refetch everything
    onSuccess: () => qc.invalidateQueries(),
  });
  const open = data?.branches.filter((b) => b.active) ?? [];
  if (open.length < 2) return null;
  return (
    <Select
      aria-label={t("สาขา")}
      className="h-9 w-auto max-w-44 text-sm"
      value={data?.currentId ?? ""}
      disabled={change.isPending}
      onChange={(e) => change.mutate(e.target.value)}
    >
      {open.map((b) => (
        <option key={b.id} value={b.id}>
          {b.name}
        </option>
      ))}
    </Select>
  );
}
