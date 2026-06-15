import { useQuery } from "@tanstack/react-query";
import { apiClient } from "../apiClient";

export type ParentAssembly = {
  identity: string;
  description: string | null;
  child_quantity: number;
};

export type WhereUsedResponse = {
  parents: ParentAssembly[];
};

export const useParentAssemblies = (
  partNumber?: string | null,
  checkTime?: string | null,
) => {
  return useQuery({
    queryKey: ["bom", "where-used", partNumber, checkTime],
    queryFn: async () => {
      const { data } = await apiClient.get<WhereUsedResponse>("/bom/where-used", {
        params: {
          part_number: partNumber,
          ...(checkTime ? { check_time: checkTime } : {}),
        },
      });
      return data;
    },
    enabled: Boolean(partNumber),
  });
};
