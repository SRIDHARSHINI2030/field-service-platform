import Link from "next/link";
import type { Me } from "@/server/database";
import { HOME, mayUse, type Role } from "@/server/permissions";
import { SignOut } from "./sign-out";
import styles from "./header.module.css";

const ROLE: Record<Role, string> = { owner: "Owner", dispatcher: "Dispatcher", technician: "Technician", customer: "Customer" };

export function Header({ me, search = "" }: { me: Me; search?: string }) {
  return (
    <header className={styles.bar}>
      <div className={styles.inside}>
        <Link className={styles.name} href={HOME[me.role]}>Tamberwick</Link>
        {mayUse(me.role, "PAGE /board") && (
          <nav aria-label="Main" className={styles.links}>
            {mayUse(me.role, "PAGE /overview") && <Link href="/overview">Overview</Link>}
            <Link href="/board">Board</Link>
            <Link href="/invoices">Invoices</Link>
            <Link href="/messages">Messages</Link>
            {mayUse(me.role, "PAGE /loans") && <Link href="/loans">Lending</Link>}
          </nav>
        )}
        {mayUse(me.role, "PAGE /search") && (
          <form action="/search" className={styles.search} role="search">
            <input name="q" type="search" defaultValue={search} placeholder="Job number, name, street or phone" aria-label="Find a job or customer" maxLength={100} />
            <button className="second">Find</button>
          </form>
        )}
        <span className={styles.who}><span>{me.name}</span> <span className="quiet">{ROLE[me.role]}</span></span>
        <SignOut />
      </div>
    </header>
  );
}
