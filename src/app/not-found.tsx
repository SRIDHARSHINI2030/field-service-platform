import Link from "next/link";

export const metadata = { title: "Not found" };

export default function NotFound() {
  return (
    <main className="narrow">
      <h1>This page was not found</h1>
      <p>It may have been moved, or your account cannot open it.</p>
      <Link className="button" href="/">Go to my start page</Link>
    </main>
  );
}
