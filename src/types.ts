import type { FunctionReturnType } from "convex/server";
import type { api } from "../convex/_generated/api";

export type WatchView = FunctionReturnType<typeof api.watches.list>[number];
export type WatchDetailData = NonNullable<FunctionReturnType<typeof api.watches.get>>;
export type ChangeView = FunctionReturnType<typeof api.changes.listForWatch>["page"][number];
export type AppStatus = FunctionReturnType<typeof api.system.status>;
