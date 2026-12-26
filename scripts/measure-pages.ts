// Times whole pages over the running website, one request after the other. DEMO_PASSWORD is the password
// that data/generate.py printed.

const website = process.env.SITE_ADDRESS ?? "http://localhost:3000";
const ROUNDS = 40;

async function signIn(email: string) {
  const answer = await fetch(`${website}/api/sign-in`, { method: "POST", headers: { "Content-Type": "application/json", Origin: website }, body: JSON.stringify({ email, password: process.env.DEMO_PASSWORD }) });
  const cookie = answer.headers.get("set-cookie")?.split(";")[0];
  if (!cookie) throw new Error(`Could not sign in as ${email}`);
  return cookie;
}

const at = (times: number[], share: number) => times[Math.min(times.length - 1, Math.ceil(times.length * share) - 1)]!.toFixed(0);

for (const email of ["dispatcher1.louisville@example.com", "owner@example.com"]) {
  const headers = { Cookie: await signIn(email) };
  for (const address of ["/board", "/invoices", "/invoices?list=sent", "/invoices?list=paid", "/messages", "/search?q=singh"]) {
    const times = [];
    for (let i = 0; i <= ROUNDS; i++) {
      const start = performance.now();
      const answer = await fetch(website + address, { headers });
      await answer.text();
      if (answer.status !== 200) throw new Error(`${address}: ${answer.status}`);
      if (i > 0) times.push(performance.now() - start);
    }
    times.sort((a, b) => a - b);
    console.log(`${email.split("@")[0]!.padEnd(24)} ${address.padEnd(22)} median ${at(times, 0.5)} ms, 95th percentile ${at(times, 0.95)} ms, slowest ${at(times, 1)} ms`);
  }
}
export {};
