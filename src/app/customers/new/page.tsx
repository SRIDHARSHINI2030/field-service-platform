import type { Metadata } from "next";
import { Header } from "@/components/header";
import { forPage } from "@/server/page";
import { CustomerForm } from "../customer-form";

export const metadata: Metadata = { title: "New customer" };

export default async function NewCustomerPage() {
  const { me } = await forPage("PAGE /customers/new", async () => true);
  return (
    <>
      <Header me={me} />
      <main className="narrow">
        <h1>New customer</h1>
        <p className="quiet">Please look with “Find” first, so that nobody is on the list twice.</p>
        <CustomerForm />
      </main>
    </>
  );
}
