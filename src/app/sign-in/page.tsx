import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { whoIsSignedIn } from "@/server/session";
import { SignInForm } from "./sign-in-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignIn() {
  if (await whoIsSignedIn()) redirect("/");
  return (
    <main className="narrow">
      <h1>Tamberwick Heating and Cooling</h1>
      <p className="quiet">Sign in with the account you got from your branch.</p>
      <SignInForm />
    </main>
  );
}
