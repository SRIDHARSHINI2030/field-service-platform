# Field service platform

Booking, dispatch and invoicing for a heating and cooling company with five branches. A customer asks for a visit, a dispatcher gives it to a technician, the technician finishes it on a phone, and the office gets a draft invoice.

Self-directed work to a simulated client brief. Tamberwick Heating and Cooling is a made-up company and all data is generated.

Two things are settled in the database and not left to the website's code:

- The five branches share one database, and no branch can read or change another branch's rows.
- A technician can never be booked twice for overlapping times, even when two dispatchers save in the same second. This also holds between two branches when a technician is lent, although neither branch can see the other's jobs.

## State

Two of five milestones are done: one job from request to draft invoice, and the dispatch board with moving, canceling and lending. Quotes, card payment and the owner's dashboard come next.

## Run it

You need Node.js 24 and Python 3.13. PostgreSQL 18.7 comes with the packages and needs no installer.

```
npm ci
copy .env.example .env          (macOS and Linux: cp .env.example .env)
```

Change both passwords in `.env`. Then start the database and leave that window open:

```
npm run db
```

In a second window, fill it with made-up work and start the website:

```
python -m venv .venv
.venv\Scripts\pip install -r data/requirements.txt          (macOS and Linux: .venv/bin/pip)
.venv\Scripts\python data/generate.py --jobs 5000           (macOS and Linux: .venv/bin/python)
npm run build
npm start
```

Open http://localhost:3000. The data script prints the accounts and their password. Leave out `--jobs 5000` to get the full 250,000 jobs.

## Tests

```
npm test                 database rules, simultaneous changes, invoices, time zones
npm run test:browser     the whole path, the board with mouse and keyboard, lending, every role on every route
```

The browser tests use Chromium from `npx playwright install chromium`, or the browser named in `CHROME_PATH`. Both start a database of their own and delete it afterwards. What they measured is in `test-results/logs`.

## How it works

`db/` holds the database as plain SQL, in the order it is applied.

- `002_who_is_signed_in.sql`: the website uses one account that can read nothing by itself. For each piece of work it hands over the session key. The database looks up whose session that is and goes on with the rights of that person's role.
- `003_row_rules.sql`: which rows each role can touch. Links between tables carry the branch, because PostgreSQL checks links without applying these rules.
- `004_booking_rule.sql`: an exclusion constraint on technician and time, including the drive to the next job.
- `005_life_of_a_job.sql`: numbers, history and the draft invoice, written together with the change that causes them.
- `007_move_and_cancel.sql`: moving a booking, taking it back, canceling, and what happens when the technician starts at the same moment.
- `008_lending.sql`: who works for which branch on which day, and what a branch may know about its people's work elsewhere.

`src/server/permissions.ts` lists who may open which page and use which route. `src/server/page.ts` and `src/server/action.ts` are the only two ways in, and both check that list. A test compares it with the files in `src/app`.

The reasons behind the larger choices are in `docs/decisions.md`.

## Limits

- The database trusts the website once, at sign-in. After that every request must come with a live session.
- There is no limit yet on how often someone can try a password.
- Customers cannot open an account themselves. The branch gives it to them.
- The board refreshes every 3 seconds. It is not pushed.
- Fingers scroll the board and do not drag. On a phone or tablet, bookings are made and moved with the form.
- On the night in November when the clock goes back, a time between 1 and 2 AM is read as the later one. The branches are closed then.
