"""Works out the owner's overview a second time and compares it with what the website calculates.

    python data/check_overview.py

This reads the plain rows of the tables and adds them up here, line by line, with its own time zones and
its own rounding. It uses no total that is stored in the database and none of the website's queries.
"""

import json
import subprocess
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from decimal import ROUND_HALF_UP, Decimal
from zoneinfo import ZoneInfo

import psycopg
from generate import admin_url

LATE_AFTER = timedelta(minutes=15)
OLD_AFTER = 30


def cents(value):
    return int(Decimal(value).quantize(Decimal(1), rounding=ROUND_HALF_UP))


def main():
    now = datetime.now(timezone.utc)
    # Every 37 minutes through the next working days, and right now.
    moments = [now + timedelta(minutes=37 * n) for n in range(120)]
    with psycopg.connect(admin_url()) as db:
        zones = {row[0]: ZoneInfo(row[1]) for row in db.execute("select id, time_zone from branch order by id")}
        names = dict(db.execute("select id, name from branch").fetchall())
        lines = defaultdict(int)
        for invoice, kind, units, price in db.execute("select invoice_id, kind::text, units, price_cents from invoice_line"):
            lines[invoice] += cents(Decimal(units) * price / 60) if kind == "labor" else units * price
        invoices = []
        for number, branch, status, rate, sent in db.execute("select id, branch_id, status::text, tax_rate, sent_at from invoice"):
            invoices.append((branch, status, lines[number] + cents(lines[number] * rate), sent and sent.astimezone(zones[branch])))
        statuses = dict(db.execute("select id, status::text from job").fetchall())
        bookings = [(branch, statuses[job], starts, ends) for branch, job, starts, ends in db.execute("select branch_id, job_id, starts_at, ends_at from booking where state = 'active'")]

    answer = subprocess.run(["node", "--conditions=react-server", "--env-file=.env", "scripts/print-overview.ts", *(at.isoformat() for at in moments)], capture_output=True, text=True, check=True)
    shown = json.loads(answer.stdout.splitlines()[-1])

    billed, bills = Counter(), Counter()
    for branch, status, total, sent in invoices:
        if status in ("sent", "paid"):
            billed[branch, sent.strftime("%Y-%m-01")] += total
            bills[branch, sent.strftime("%Y-%m-01")] += 1

    compared, wrong = 0, []

    def compare(what, website, here):
        nonlocal compared
        compared += 1
        if website != here:
            wrong.append(f"{what}: website {website}, here {here}")

    for month in shown["months"]:
        for branch in month["branches"]:
            key = (branch["id"], month["month"])
            compare(f"billed {key}", branch["billed"], billed.pop(key, 0))
            compare(f"number of invoices {key}", branch["bills"], bills[key])
        compare(f"billed, all, {month['month']}", month["total"]["billed"], sum(branch["billed"] for branch in month["branches"]))
    compare("months the website does not show", 0, len(billed))

    jobs_seen = late_seen = 0
    for at, view in zip(moments, shown["moments"], strict=True):
        for branch in view["branches"]:
            here = at.astimezone(zones[branch["id"]])
            open_ones = [(total, sent) for b, status, total, sent in invoices if b == branch["id"] and status == "sent"]
            old_ones = [total for total, sent in open_ones if (here.date() - sent.date()).days > OLD_AFTER]
            mine = [(status, starts, ends) for b, status, starts, ends in bookings if b == branch["id"]]
            jobs = sum(starts.astimezone(here.tzinfo).date() == here.date() for _, starts, _ in mine)
            late = sum(status == "booked" and starts + LATE_AFTER < at or status == "started" and ends < at for status, starts, ends in mine)
            jobs_seen, late_seen = max(jobs_seen, jobs), max(late_seen, late)
            label = f"{names[branch['id']]} at {here:%a %b %d %H:%M}"
            for what, value in (("unpaid", sum(total for total, _ in open_ones)), ("unpaidBills", len(open_ones)), ("old", sum(old_ones)), ("oldBills", len(old_ones)), ("jobs", jobs), ("late", late)):
                compare(f"{what}, {label}", branch[what], value)

    invoiced = sum(total for _, status, total, _ in invoices if status in ("sent", "paid"))
    print(f"{len(statuses):,} jobs, {len(invoices):,} invoices with {sum(1 for _ in lines):,} sums over their lines, {len(shown['months'])} months, {len(zones)} branches, {len(moments)} moments from {moments[0]:%Y-%m-%d %H:%M} to {moments[-1]:%Y-%m-%d %H:%M} UTC")
    print(f"Billed in all months: website ${sum(m['total']['billed'] for m in shown['months']) / 100:,.2f}, separate sum ${invoiced / 100:,.2f}")
    print(f"Most jobs of one branch on a day {jobs_seen}, most late at a time {late_seen}")
    print(f"Compared {compared:,} values, different {len(wrong)}")
    print("Overview in the database: median {median:.1f} ms, 95th percentile {p95:.1f} ms, slowest {slowest:.1f} ms".format(**shown["ms"]))
    for line in wrong[:10]:
        print("  " + line)
    raise SystemExit(1 if wrong else 0)


if __name__ == "__main__":
    main()
