import type { Metadata } from "next";
import { Header } from "@/components/header";
import { isDemo } from "@/server/demo";
import { forPage } from "@/server/page";
import { PasswordForm } from "./password-form";

export const metadata: Metadata = { title: "Your account" };

export default async function AccountPage() {
  const { me, data: email } = await forPage("PAGE /account", async (db) => (await db.query<{ email: string }>("select email from app.my_login()")).rows[0]?.email ?? null);
  return (
    <>
      <Header me={me} />
      <main className="narrow">
        <h1>Your account</h1>
        <p>{me.name}<br />{email}</p>
        <h2>Change your password</h2>
        {isDemo ? <p className="quiet">This is switched off in the demo, because all visitors share these accounts.</p> : <PasswordForm email={email} />}
      </main>
    </>
  );
}
