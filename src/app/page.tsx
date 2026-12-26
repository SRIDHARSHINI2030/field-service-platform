import { redirect } from "next/navigation";
import { HOME } from "@/server/permissions";
import { whoIsSignedIn } from "@/server/session";

export default async function Start() {
  const me = await whoIsSignedIn();
  redirect(me ? HOME[me.role] : "/sign-in");
}
