import * as z from "zod";
import { action, Refused } from "@/server/action";
import { signIn } from "@/server/session";

const schema = z.object({ email: z.email("Enter your email address."), password: z.string().min(1, "Enter your password.").max(200) });

export const POST = action("POST /api/sign-in", schema, async ({ input, address }) => {
  if (!(await signIn(input.email, address, input.password))) {
    throw new Refused(400, "The email or the password is not right.");
  }
  return {};
});
