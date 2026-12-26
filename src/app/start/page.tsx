import type { Metadata } from "next";
import { StartForm } from "./start-form";

export const metadata: Metadata = { title: "Choose a password" };

export default function StartPage() {
  return (
    <main className="narrow">
      <h1>Tamberwick Heating and Cooling</h1>
      <StartForm />
    </main>
  );
}
