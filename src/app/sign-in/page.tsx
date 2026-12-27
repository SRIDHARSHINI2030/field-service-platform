import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { doors } from "@/server/demo";
import { whoIsSignedIn } from "@/server/session";
import { DemoDoors } from "./demo-doors";
import { SignInForm } from "./sign-in-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignIn() {
  if (await whoIsSignedIn()) redirect("/");
  if (doors) {
    return (
      <main className="doors">
        <h1>Tamberwick Heating and Cooling</h1>
        <p>A field service platform for a company with five branches: booking, jobs, quotes, invoices and card payment. Choose a role to look around.</p>
        <DemoDoors doors={doors} />
        <details>
          <summary>Sign in with an account that you made here</summary>
          <SignInForm />
        </details>
      </main>
    );
  }
  return (
    <main className="narrow">
      <h1>Tamberwick Heating and Cooling</h1>
      <p className="quiet">Sign in with the account you got from your branch.</p>
      <SignInForm />
    </main>
  );
}
