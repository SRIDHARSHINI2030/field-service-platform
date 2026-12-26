"""Fills an empty database with made-up work for Tamberwick Heating and Cooling.

    python data/generate.py                  250,000 jobs, a little more than four years
    python data/generate.py --jobs 5000      a small set for trying things out

The same --jobs, --today and --seed always give the same data. Names are random combinations, phone
numbers use the 555-01 range that is kept for fiction, and email addresses use example.com.
"""

import argparse
import base64
import hashlib
import os
import pathlib
import random
import secrets
import sys
import time
from datetime import date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from zoneinfo import ZoneInfo

import psycopg

TECHNICIANS = {1: 16, 2: 15, 3: 12, 4: 9, 5: 8}
KNOWN = {1: ["Marcus Hale", "Dana Whitfield", "Luis Ortega", "Priya Nair", "Owen Baxter"], 2: ["Ravi Menon"]}
JOBS_PER_CUSTOMER = 6
HISTORY_DAYS = 90
STEP = 30

FIRST = """Aaron Alice Amir Andre Anita Arjun Beth Brian Carla Carlos Chen Claire Dale Darius Denise Diego Donna Elena
Emma Eric Esther Farah Felix Fiona Frank Gloria Grace Hannah Hector Helen Henry Hugo Ian Imani Irene Isaac Ivy Jack
Jamal Jane Jorge Joyce Karen Karim Keith Kim Laura Leah Leo Linda Lucas Lucy Malik Maria Martin Maya Megan Miguel Mina
Nadia Naomi Neil Nina Noah Nora Olga Omar Oscar Pablo Paula Peter Quinn Rachel Rahul Rosa Ruth Sam Sara Sean Sofia
Stan Tara Theo Tina Tomas Uma Vera Victor Wade Wendy Yusuf Zoe""".split()
LAST = """Abbott Adler Ahmed Alvarez Banks Barrett Bauer Bell Bishop Bose Brandt Briggs Burke Calder Castro Chan Cole
Costa Cross Dalton Das Dean Diaz Doyle Drake Eaton Ellis Farrell Fischer Flores Ford Foster Garza Gibbs Grant Greene
Gupta Hardy Hayes Holt Hughes Iqbal Jensen Joshi Kane Keller Khan Klein Lam Lane Larsen Lee Lopez Lowe Marsh Mason
Mehta Mills Moreno Moss Nash Nguyen Nolan Ortiz Page Park Patel Perry Pierce Price Quinn Ramos Reed Reyes Rhodes Rossi
Roy Sato Shah Shaw Silva Singh Stone Sutton Tran Vance Vega Wagner Walsh Ward Webb West Whitlow Wolfe Wright Yates
Young Zhang""".split()
STREETS = """Alder Ash Barley Birch Brook Canal Cedar Chapel Clover Creek Elm Fern Field Garden Grove Hazel Hickory
Hill Juniper Lake Laurel Linden Maple Meadow Mill Oak Orchard Park Pine Poplar Quarry Ridge River Spring Stone Sycamore
Valley Walnut Willow Wren""".split()
WAYS = ["Street", "Lane", "Court", "Avenue", "Road", "Drive"]

# kind: words of the customer, what the technician did, parts with their chance
WORK = {
    1: (["No heat since this morning", "The furnace clicks but does not start", "House is at 55 degrees", "Heat stops after a minute"],
        ["Cleaned the flame sensor, burner starts every time", "Replaced the igniter and tested three starts", "Gas valve was stuck, replaced it", "Reset the limit switch and changed the filter"],
        [(1, 0.35), (4, 0.3), (10, 0.08), (2, 0.3)]),
    2: (["AC runs but the air is warm", "Outside unit does not start", "Upstairs stays hot"],
        ["Replaced the run capacitor, outside unit starts", "Cleaned the coil, 18 degrees between intake and outlet", "Replaced the contactor"],
        [(3, 0.45), (8, 0.25), (2, 0.3)]),
    3: (["Water under the air handler", "Ceiling is wet below the unit"],
        ["Cleared the drain line and tested it with water", "Replaced the condensate pump"],
        [(9, 0.4)]),
    4: (["Loud rattle when it starts", "It whistles at night", "Banging in the ducts"],
        ["Tightened the panel and the blower mount", "Balanced the blower wheel", "Opened two closed dampers, pressure is normal"],
        [(2, 0.2)]),
    5: (["Yearly check", "Tune-up before the season"],
        ["Checked and cleaned the system, all values in range", "Yearly check done, filter changed"],
        [(2, 0.8), (3, 0.05)]),
    6: (["Thermostat screen is blank", "It does not follow the schedule"],
        ["Installed a new thermostat and set the schedule", "Replaced the batteries and set it up again"],
        [(6, 0.4), (7, 0.35)]),
    7: ([""], ["Changed the filter"], [(2, 1.0)]),
    8: (["Fan does not turn"], ["Replaced the blower motor and measured the current"], [(5, 1.0), (3, 0.5)]),
    9: (["New system, quote accepted"], ["Installed the new system, started it and showed the customer how to use it"], [(7, 0.6)]),
}
WINTER = {1: 34, 2: 0, 3: 5, 4: 10, 5: 18, 6: 11, 7: 12, 8: 7, 9: 3}
SUMMER = {1: 0, 2: 34, 3: 12, 4: 9, 5: 16, 6: 10, 7: 11, 8: 5, 9: 3}
BETWEEN = {1: 6, 2: 6, 3: 6, 4: 11, 5: 38, 6: 11, 7: 14, 8: 4, 9: 4}


def season(day):
    """What kind of work comes in, and how many jobs fit into a technician's day."""
    if day.month in (12, 1, 2):
        return WINTER, (4, 5, 5)
    if day.month in (6, 7, 8):
        return SUMMER, (4, 5, 5)
    return BETWEEN, (3, 4, 4)


def cents(value):
    return int(Decimal(value).quantize(Decimal(1), rounding=ROUND_HALF_UP))


def hash_password(password):
    n, r, p, salt = 2**17, 8, 1, secrets.token_bytes(16)
    key = hashlib.scrypt(password.encode(), salt=salt, n=n, r=r, p=p, dklen=32, maxmem=256 * 1024 * 1024)
    return f"scrypt${n}${r}${p}${base64.b64encode(salt).decode()}${base64.b64encode(key).decode()}"


def admin_url():
    if "DATABASE_ADMIN_URL" in os.environ:
        return os.environ["DATABASE_ADMIN_URL"]
    settings = pathlib.Path(__file__).resolve().parent.parent / ".env"
    for line in settings.read_text(encoding="utf-8").splitlines() if settings.exists() else []:
        name, _, value = line.partition("=")
        if name.strip() == "DATABASE_ADMIN_URL":
            return value.strip()
    sys.exit("DATABASE_ADMIN_URL is not set. Copy .env.example to .env first.")


class Company:
    def __init__(self, db, rng, today):
        self.rng, self.today = rng, today
        self.branches = {row[0]: row for row in db.execute(
            "select id, name, time_zone, opens_at, closes_at, travel_minutes, labor_cents_per_hour, tax_rate from branch")}
        self.kinds = {row[0]: row for row in db.execute("select id, planned_minutes, urgent from job_kind")}
        self.parts = {row[0]: row for row in db.execute("select id, name, price_cents from part")}
        self.rows = {name: [] for name in COLUMNS}
        self.ids = dict.fromkeys(COLUMNS, 0)
        self.zones, self.staff, self.lent = {}, {}, {}

    def add(self, table, *values):
        self.ids[table] += 1
        self.rows[table].append((self.ids[table], *values))
        return self.ids[table]

    def name(self):
        return f"{self.rng.choice(FIRST)} {self.rng.choice(LAST)}"

    def at(self, branch, day, minutes):
        """Local clock time of the branch, as a moment with its offset."""
        zone = self.zones.setdefault(branch, ZoneInfo(self.branches[branch][2]))
        return datetime(day.year, day.month, day.day, tzinfo=zone) + timedelta(minutes=minutes)

    def add_people(self, password_hash, customers_per_branch):
        self.add("app_user", None, "owner", "Judith Tamber", "owner@example.com", password_hash)
        for branch, (_, city, *_rest) in self.branches.items():
            at = f"{city.lower().replace(' ', '')}@example.com"
            dispatchers = [["Dora Whitlow", self.name()], [self.name(), self.name()]][branch != 1]
            for i, person in enumerate(dispatchers, 1):
                self.add("app_user", branch, "dispatcher", person, f"dispatcher{i}.{at}", password_hash)
            technicians = []
            for i in range(TECHNICIANS[branch]):
                person = KNOWN.get(branch, [])[i] if i < len(KNOWN.get(branch, [])) else self.name()
                user = self.add("app_user", branch, "technician", person, f"technician{i + 1}.{at}", password_hash)
                technicians.append((self.add("technician", branch, user, person), person))
            customers = []
            for i in range(customers_per_branch[branch]):
                person = self.name()
                # Two customers in each branch can sign in. The others would get their account by mail.
                user = self.add("app_user", branch, "customer", person, f"customer{i + 1}.{at}", password_hash) if i < 2 else None
                street = f"{self.rng.randint(1, 1999)} {self.rng.choice(STREETS)} {self.rng.choice(WAYS)}"
                customers.append(self.add("customer", branch, user, person, f"502 555 01{self.rng.randint(0, 99):02}", street, city))
            self.staff[branch] = (dispatchers, technicians, customers)

    def add_loans(self):
        """Ravi Menon helps out in Louisville for three days, and someone from Evansville goes next week."""
        for home, to, first in ((2, 1, 0), (4, 5, 7)):
            technician = self.staff[home][1][0][0]
            days = (self.today + timedelta(days=first), self.today + timedelta(days=first + 2))
            self.add("loan", technician, home, to, *days)
            self.lent[technician] = days

    def is_lent(self, technician, day):
        first, last = self.lent.get(technician, (day, day - timedelta(days=1)))
        return first <= day <= last

    def plan_day(self, day, share=1.0):
        """Gives (branch, technician, start, kind) for one working day of the whole company."""
        weights, per_day = season(day)
        kinds, chances = list(weights), list(weights.values())
        for branch, (_, _, _, opens, closes, travel, *_rest) in self.branches.items():
            begin, end = opens.hour * 60, closes.hour * 60
            for technician in self.staff[branch][1]:
                clock = begin
                for _ in range(self.rng.choice(per_day)):
                    kind = self.rng.choices(kinds, chances)[0]
                    minutes = self.kinds[kind][1]
                    if clock + minutes > end:
                        break
                    if self.rng.random() < share:
                        yield branch, technician, clock, kind
                    clock += minutes + travel + self.rng.choice((0, 0, STEP))
                    clock += -clock % STEP

    def add_job(self, day, branch, technician, clock, kind, finished):
        rng = self.rng
        dispatchers, _, customers = self.staff[branch]
        minutes, urgent = self.kinds[kind][1:]
        says, notes, part_chances = WORK[kind]
        customer = rng.choice(customers)
        starts = self.at(branch, day, clock)
        asked = self.at(branch, day - timedelta(days=0 if urgent and clock > 600 else rng.randint(1, 5)), rng.randint(420, 480))
        ends = starts + timedelta(minutes=minutes)
        worked = max(10, round(minutes * rng.uniform(0.6, 1.3))) if finished else None
        done = starts + timedelta(minutes=worked) if finished else None
        note = rng.choice(notes) if finished else None
        job = self.add("job", branch, customer, kind, "finished" if finished else "booked", urgent, rng.choice(says), day, "morning" if clock < 720 else "afternoon",
                       minutes, asked, starts if finished else None, done, worked, note)
        self.add("booking", branch, job, technician[0], "active", starts, ends, ends + timedelta(minutes=self.branches[branch][5]))
        if (self.today - day).days <= HISTORY_DAYS:
            self.add("job_event", branch, job, asked, "Customer", "requested")
            self.add("job_event", branch, job, asked + timedelta(minutes=rng.randint(2, 60)), rng.choice(dispatchers), "booked")
            if finished:
                self.add("job_event", branch, job, starts, technician[1], "started")
                self.add("job_event", branch, job, done, technician[1], "finished")
        if finished:
            self.add_invoice(day, branch, job, customer, worked, done, part_chances)

    def add_invoice(self, day, branch, job, customer, worked, done, part_chances):
        rate, tax_rate = self.branches[branch][6:8]
        labor = cents(Decimal(worked) * rate / 60)
        lines = [("Labor", f"{worked // 60} h {worked % 60} min", rate, labor)]
        for part, chance in part_chances:
            if self.rng.random() < chance:
                _, name, price = self.parts[part]
                quantity = self.rng.choice((1, 1, 1, 2)) if part == 2 else 1
                self.add("job_part", branch, job, part, name, quantity, price)
                lines.append((name, str(quantity), price, price * quantity))
        subtotal = sum(line[3] for line in lines)
        tax = cents(subtotal * tax_rate)
        age = (self.today - day).days
        status = "draft" if age <= 1 else "paid" if self.rng.random() < min(0.985, age / 45) else "sent"
        invoice = self.add("invoice", branch, job, customer, status, done, tax_rate, subtotal, tax, subtotal + tax)
        for position, line in enumerate(lines, 1):
            self.add("invoice_line", branch, invoice, position, *line)

    def add_waiting(self):
        weights, _ = season(self.today)
        kinds = [kind for kind in weights if kind <= 6]
        for branch, (_, _, customers) in self.staff.items():
            for _ in range(self.rng.randint(4, 9)):
                kind = self.rng.choices(kinds, [weights[kind] for kind in kinds])[0]
                minutes, urgent = self.kinds[kind][1:]
                asked = self.at(branch, self.today - timedelta(days=self.rng.randint(1, 2)), self.rng.randint(480, 1000))
                job = self.add("job", branch, self.rng.choice(customers), kind, "requested", urgent, self.rng.choice(WORK[kind][0]),
                               self.today + timedelta(days=self.rng.randint(0, 4)), self.rng.choice(("morning", "afternoon", "any")),
                               minutes, asked, None, None, None, None)
                self.add("job_event", branch, job, asked, "Customer", "requested")


COLUMNS = {
    "app_user": "branch_id, role, name, email, password_hash",
    "technician": "branch_id, user_id, name",
    "customer": "branch_id, user_id, name, phone, street, city",
    "loan": "technician_id, home_branch_id, to_branch_id, first_day, last_day",
    "job": "branch_id, customer_id, kind_id, status, urgent, details, wanted_on, wanted_part, planned_minutes, requested_at, started_at, finished_at, worked_minutes, work_notes",
    "booking": "branch_id, job_id, technician_id, state, starts_at, ends_at, free_at",
    "job_part": "branch_id, job_id, part_id, name, quantity, price_cents",
    "job_event": "branch_id, job_id, at, who, what",
    "invoice": "branch_id, job_id, customer_id, status, created_at, tax_rate, subtotal_cents, tax_cents, total_cents",
    "invoice_line": "branch_id, invoice_id, position, what, quantity, price_cents, amount_cents",
}
NUMBERED = {"job": 9, "invoice": 4}  # place of the date by which the numbers of a branch run


def give_numbers(company, table):
    """Job and invoice numbers run per branch in the order of time."""
    last, place = {}, NUMBERED[table] + 1
    numbered = {}
    for row in sorted(company.rows[table], key=lambda row: (row[place], row[0])):
        last[row[1]] = last.get(row[1], 10000) + 1
        numbered[row[0]] = last[row[1]]
    company.rows[table] = [(*row, numbered[row[0]]) for row in company.rows[table]]
    return last


def load(db, company):
    for table, columns in COLUMNS.items():
        columns += ", number" if table in NUMBERED else ""
        # The triggers would write numbers, history and invoices a second time. The booking rule is
        # not a trigger and stays on, so data with an overlap cannot be loaded.
        db.execute(f"alter table {table} disable trigger user")
        with db.cursor().copy(f"copy {table} (id, {columns}) from stdin") as copy:
            for row in company.rows[table]:
                copy.write_row(row)
        db.execute(f"alter table {table} enable trigger user")
        db.execute(f"select setval(pg_get_serial_sequence('{table}', 'id'), {company.ids[table]})")


def main():
    options = argparse.ArgumentParser(description="Fills an empty database with made-up work.")
    options.add_argument("--jobs", type=int, default=250_000)
    options.add_argument("--today", type=date.fromisoformat, default=date.today())
    options.add_argument("--seed", type=int, default=2026)
    given = options.parse_args()
    started = time.perf_counter()

    with psycopg.connect(admin_url()) as db:
        if db.execute("select exists (select from app_user)").fetchone()[0]:
            sys.exit("This database already has data in it. Nothing was changed.")
        password = os.environ.get("DEMO_PASSWORD") or secrets.token_urlsafe(9)
        company = Company(db, random.Random(given.seed), given.today)
        whole = sum(TECHNICIANS.values())
        company.add_people(hash_password(password), {b: max(20, given.jobs // JOBS_PER_CUSTOMER * n // whole) for b, n in TECHNICIANS.items()})

        day = given.today - timedelta(days=1)
        while company.ids["job"] < given.jobs:
            if day.weekday() < 5:
                for job in list(company.plan_day(day)):
                    if company.ids["job"] < given.jobs:
                        company.add_job(day, *job, finished=True)
            day -= timedelta(days=1)
        company.add_loans()
        for ahead, share in enumerate((0.8, 0.6, 0.45, 0.3, 0.2, 0.1, 0.1)):
            day = given.today + timedelta(days=ahead)
            if day.weekday() < 5:
                for branch, technician, clock, kind in list(company.plan_day(day, share)):
                    # The home branch keeps only the first hours of a technician it has lent.
                    if clock < 600 or not company.is_lent(technician[0], day):
                        company.add_job(day, branch, technician, clock, kind, finished=False)
        company.add_waiting()

        for table, what in (("job", "job"), ("invoice", "invoice")):
            for branch, last in give_numbers(company, table).items():
                db.execute("insert into branch_counter values (%s, %s, %s)", (branch, what, last))
        load(db, company)

    with psycopg.connect(admin_url(), autocommit=True) as db:
        db.execute("vacuum analyze")
        size = db.execute("select pg_size_pretty(pg_database_size(current_database()))").fetchone()[0]
    print(f"{company.ids['job']:,} jobs, {company.ids['invoice']:,} invoices, {company.ids['customer']:,} customers. Database {size}, {time.perf_counter() - started:.0f} s.")
    print("Accounts: owner@example.com, dispatcher1.louisville@example.com, technician1.louisville@example.com,")
    print("customer1.louisville@example.com, and the same for nashville, lexington, evansville and bowlinggreen.")
    print(f"Password for all of them: {password}")


if __name__ == "__main__":
    main()
