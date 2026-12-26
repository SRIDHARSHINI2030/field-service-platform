import * as z from "zod";
import { action } from "@/server/action";
import { signOut } from "@/server/session";

export const POST = action("POST /api/sign-out", z.unknown(), async () => {
  await signOut();
  return {};
});
