"use client";

export default function Failed({ reset }: { reset: () => void }) {
  return (
    <main className="narrow">
      <h1>The page could not be loaded</h1>
      <p>Something went wrong on our side. Your saved work is safe.</p>
      <button onClick={reset}>Try again</button>
    </main>
  );
}
