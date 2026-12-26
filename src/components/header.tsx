import Link from "next/link";
import type { Me } from "@/server/database";
import { HOME, type Role } from "@/server/permissions";
import { SignOut } from "./sign-out";
import styles from "./header.module.css";

const ROLE: Record<Role, string> = { owner: "Owner", dispatcher: "Dispatcher", technician: "Technician", customer: "Customer" };

export function Header({ me }: { me: Me }) {
  return (
    <header className={styles.bar}>
      <div className={styles.inside}>
        <Link className={styles.name} href={HOME[me.role]}>Tamberwick</Link>
        <span className={styles.who}><span>{me.name}</span> <span className="quiet">{ROLE[me.role]}</span></span>
        <SignOut />
      </div>
    </header>
  );
}
