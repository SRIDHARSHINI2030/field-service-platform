"""Seventy members of staff at work at the same time, on the full data.

    locust -f load/locustfile.py --headless --host http://localhost:3000 -u 71 -r 1 -t 6m --reset-stats --only-summary

The password of the made-up staff is read from DEMO_PASSWORD. People sign in one per second, and the counting
starts when all of them are in.

Everyone does what their window really does. A dispatcher's board asks for news every 3 seconds, and now and
then the dispatcher searches, opens a job, moves a booking or looks at the invoices. A technician looks at the
day and opens jobs. The owner watches the overview. Only requests to the server are made; no browser draws
the pages.

DISPATCHERS and TECHNICIANS set how many there are. The company has 10 and 60. With 70 and 0 all of them sit
in front of a board, which is much harder than real life.
"""

import os
import random
from datetime import datetime, timedelta

from locust import HttpUser, constant_pacing, between, events, task

DISPATCHERS = int(os.environ.get("DISPATCHERS", 10))
TECHNICIANS = int(os.environ.get("TECHNICIANS", 60))
PASSWORD = os.environ["DEMO_PASSWORD"]
STAFF = {"louisville": 16, "nashville": 15, "lexington": 12, "evansville": 9, "bowlinggreen": 8}
WORDS = "singh laurel|garza|vega oak|502 555 0142|webb|linden|reed 14|zoe|main|abbott|J-10{0:03}|J-2{0:04}|hughes|maple lane|cole".split("|")

dispatchers = [f"dispatcher{n}.{branch}" for n in (1, 2) for branch in STAFF]
technicians = [f"technician{n}.{branch}" for branch, count in STAFF.items() for n in range(1, count + 1)]
given = {"dispatcher": 0, "technician": 0}


class Staff(HttpUser):
    abstract = True

    def sign_in(self, name):
        # The website refuses requests without the address of the page they come from.
        self.client.headers["Origin"] = self.host
        self.client.post("/api/sign-in", json={"email": f"{name}@example.com", "password": PASSWORD}, name="sign in")

    def turn(self, role, names):
        given[role] += 1
        return names[(given[role] - 1) % len(names)]


class Dispatcher(Staff):
    fixed_count = DISPATCHERS
    wait_time = constant_pacing(3)

    def on_start(self):
        self.board, self.day = None, None
        self.sign_in(self.turn("dispatcher", dispatchers))
        self.client.get("/board", name="page: board")

    @task
    def look_at_the_board(self):
        parameters = {"day": self.day} if self.day else {}
        with self.client.get("/api/board", params=parameters, name="board: news", catch_response=True) as answer:
            if answer.ok:
                self.board = answer.json()
                if self.day and self.board["day"] != self.day:
                    answer.failure("another day than asked for")
        if self.board and random.random() < 0.15:
            random.choices([self.search, self.open_job, self.move, self.change_day, self.invoices], [4, 3, 3, 2, 1])[0]()

    def search(self):
        words = random.choice(WORDS).format(random.randint(0, 999))
        with self.client.get("/search", params={"q": words}, name="search", catch_response=True) as answer:
            if "Results for" not in answer.text:
                answer.failure("no results page")

    def open_job(self):
        if self.board["bookings"]:
            self.client.get(f"/jobs/{random.choice(self.board['bookings'])['jobId']}", name="page: job")

    def move(self):
        """Tries a random free or taken time. "Taken" is a right answer, too."""
        open_ones = [booking for booking in self.board["bookings"] if booking["status"] == "booked"]
        if not open_ones:
            return
        booking = random.choice(open_ones)
        wish = {
            "technicianId": random.choice(self.board["technicians"])["id"], "day": self.board["day"],
            "time": f"{random.randint(8, 15):02}:{random.choice(('00', '30'))}", "version": booking["version"],
        }
        with self.client.post(f"/api/jobs/{booking['jobId']}/move", json=wish, name="move a booking", catch_response=True) as answer:
            if answer.status_code == 409:
                answer.success()

    def change_day(self):
        """Yesterday, today, or one of the next days."""
        day = datetime.fromisoformat(self.board["today"]) + timedelta(days=random.choice((-3, 0, 0, 0, 1, 2)))
        self.day = day.date().isoformat()
        self.client.get("/board", params={"day": self.day}, name="page: board")

    def invoices(self):
        self.client.get("/invoices", params={"list": random.choice(("draft", "sent", "paid"))}, name="page: invoices")


class Technician(Staff):
    fixed_count = TECHNICIANS
    wait_time = between(10, 40)

    def on_start(self):
        self.sign_in(self.turn("technician", technicians))
        self.jobs = []

    @task(2)
    def look_at_the_day(self):
        answer = self.client.get("/day", name="page: day")
        self.jobs = [part.split('"')[0] for part in answer.text.split('href="/day/')[1:]]

    @task(1)
    def open_job(self):
        if self.jobs:
            job = random.choice(self.jobs)
            with self.client.get(f"/day/{job}", name="page: day, job", catch_response=True) as answer:
                # The dispatcher may have given the job to somebody else since the list was opened. Then "not found"
                # is right, but only if the job is really gone from this day.
                if answer.status_code == 404:
                    self.look_at_the_day()
                    if job not in self.jobs:
                        answer.success()


class Owner(Staff):
    fixed_count = 1
    wait_time = constant_pacing(5)

    def on_start(self):
        self.sign_in("owner")

    @task
    def look(self):
        with self.client.get("/overview", name="overview", catch_response=True) as answer:
            if "All five branches" not in answer.text:
                answer.failure("no overview")


@events.quitting.add_listener
def sum_up(environment, **_):
    """The criterion: 95 of 100 board and search requests within 300 ms, the overview within 1 second."""
    stats = environment.stats
    merged = {}
    for (name, _method), entry in stats.entries.items():
        merged[name] = entry
    groups = [("board and search", ["board: news", "page: board", "search"], 300), ("overview", ["overview"], 1000)]
    print(f"\nPeople at work: {DISPATCHERS} dispatchers, {TECHNICIANS} technicians, 1 owner")
    print(f"{'':20} {'requests':>9} {'failed':>7} {'median':>8} {'95 %':>8} {'99 %':>8} {'slowest':>8}")

    def line(name, times, count, failed):
        ordered = sorted(times.items())

        def at(share):
            seen = 0
            for value, number in ordered:
                seen += number
                if seen >= share * count:
                    return value
            return 0

        print(f"{name:20} {count:9,} {failed:7} {at(0.5):5.0f} ms {at(0.95):5.0f} ms {at(0.99):5.0f} ms {ordered[-1][0] if ordered else 0:5.0f} ms")
        return at(0.95)

    for name, entry in sorted(merged.items()):
        line(name, entry.response_times, entry.num_requests, entry.num_failures)
    print()
    for title, names, limit in groups:
        times, count, failed = {}, 0, 0
        for name in names:
            if name in merged:
                count += merged[name].num_requests
                failed += merged[name].num_failures
                for value, number in merged[name].response_times.items():
                    times[value] = times.get(value, 0) + number
        slowest = line(title, times, count, failed)
        passed = count > 0 and failed == 0 and slowest <= limit
        print(f"  95 of 100 within {limit} ms: {'yes' if passed else 'NO'}")
        if not passed:
            environment.process_exit_code = 1
    print(f"Requests per second: {stats.total.total_rps:.1f}")
