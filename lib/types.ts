import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";

export type PublicProfile = NonNullable<FunctionReturnType<typeof api.profiles.get>>;
export type PublicPlan = FunctionReturnType<typeof api.plans.listActive>[number];
