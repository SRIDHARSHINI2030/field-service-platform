# Field service platform

Booking, dispatch and invoicing for a heating and cooling company with five branches. A customer asks for a visit, the office sends a quote, a dispatcher gives the job to a technician, the technician finishes it on a phone, and the customer pays the invoice by card.

**Live demo: https://tamberwick-field-service.onrender.com** Choose a role with one button, no account needed. It runs on a free server that sleeps when nobody is there, so the first page can take about a minute. The branch `live-demo` says how it works.

Self-directed work to a simulated client brief. Tamberwick Heating and Cooling is a made-up company and all data is generated.

These things are settled in the database and not left to the website's code:

- The five branches share one database, and no branch can read or change another branch's rows.
- A technician can never be booked twice for overlapping times, even when two dispatchers save in the same second. This also holds between two branches when a technician is lent, although neither branch can see the other's jobs.
- A quote or an invoice that was sent never changes, and a payment counts once, however often and in whatever order the card company reports it.

![The board of one branch on a Monday in December](docs/pictures/board.png)

## State

Finished: one job from request to invoice, the dispatch board with moving, canceling and lending, quotes, PDF files and card payment in test mode, the owner's overview with a load test, accounts and settings that the client looks after alone, and the security check. Card payment was also run against Stripe itself, in its test mode.

## Run it

You need Node.js 24 and Python 3.13. PostgreSQL 18.7 comes with the packages and needs no installer.

```
npm ci
copy .env.example .env          (macOS and Linux: cp .env.example .env)
```

Change both passwords and the signing secret in `.env`. Then start the database and leave that window open:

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

Card payment needs one more window. It starts a stand-in for the card company, which shows a page with test buttons and takes no card:

```
npm run card
```

Open http://localhost:3000. The data script prints the accounts and their password. Leave out `--jobs 5000` to get the full 250,000 jobs.

To start with an empty system instead of made-up data, leave out the data script and make the first account:

```
npm run owner -- "Judith Tamber" judith@example.com
```

It prints a link with which the owner chooses a password. Everybody else is added on the website. The same command makes a new link for an owner who forgot the password.

## Tests

```
npm test                 database rules, simultaneous changes, quotes, invoices, payments, PDF files, time zones, accounts
npm run test:browser     the whole path, the board with mouse and keyboard, lending, payment, the overview, accounts, attacks, every role on every route
```

The browser tests use Chromium from `npx playwright install chromium`, or the browser named in `CHROME_PATH`. Both start a database of their own and delete it afterwards. What they measured is in `test-results/logs`.

Two more checks need the database with the full data. The first adds up every invoice line in Python and compares the result with the overview, for each month and for 120 moments of the next days. The second lets 71 people work at the same time while the website runs:

```
.venv\Scripts\python data/check_overview.py

.venv\Scripts\pip install -r load/requirements.txt
set DEMO_PASSWORD=...
.venv\Scripts\locust -f load/locustfile.py --headless --host http://localhost:3000 -u 71 -r 1 -t 6m --reset-stats --only-summary
```

The company is closed on weekends, so nobody is late and the boards are empty then. Run both on a working day in Louisville, which in Asia and Australia begins in the evening.

## How it works

`db/` holds the database as plain SQL, in the order it is applied.

- `002_who_is_signed_in.sql`: the website uses one account that can read nothing by itself. For each piece of work it hands over the session key. The database looks up whose session that is and goes on with the rights of that person's role.
- `003_row_rules.sql`: which rows each role can touch. Links between tables carry the branch, because PostgreSQL checks links without applying these rules.
- `004_booking_rule.sql`: an exclusion constraint on technician and time, including the drive to the next job.
- `005_life_of_a_job.sql`: numbers, history and the draft invoice, written together with the change that causes them.
- `007_move_and_cancel.sql`: moving a booking, taking it back, canceling, and what happens when the technician starts at the same moment.
- `008_lending.sql`: who works for which branch on which day, and what a branch may know about its people's work elsewhere.
- `009_quotes.sql`: quotes with versions, sending and correcting invoices, and what makes a sent document unchangeable.
- `010_payments.sql`: what a message from the card company may do, and why it can come twice, late or in the wrong order.
- `011_overview.sql`: two indexes that let the overview read only this month's invoices and the open jobs.
- `012_accounts.sql`: sign-in links, the limit on wrong passwords, and who looks after whose account.
- `013_settings.sql`: tax, prices and parts, and a list of who changed them.
- `014_by_phone.sql`: what the office writes down for customers without an online account: answers to quotes, checks, cash and bank transfers.
- `015_second_phone_add.sql`, `016_second_phone_fill.sql` and `017_second_phone_column_gone.sql`: the phone numbers move into a table of their own, over three releases and without a pause.

`src/server/permissions.ts` lists who may open which page and use which route. `src/server/page.ts` and `src/server/action.ts` are the only two ways in for people, and both check that list. A test compares it with the files in `src/app`. The third way in is `src/app/api/card-messages`, for the card company. It reads only what carries the right signature.

`src/server/cards.ts` talks to Stripe through its own library. `scripts/card-stand-in.ts` answers the same calls on this computer, turns down settings that Stripe does not know, and sends the same signed messages. Which of the two is used depends only on `STRIPE_ADDRESS` in `.env`. A key for real money is refused.

`src/server/pdf.ts` draws quotes and invoices. The font is Liberation Sans, which has a license of its own in `assets/fonts`.

The reasons behind the larger choices are in `docs/decisions.md`. How the website is protected, and what was checked, is in `docs/security.md`.

## On a real address

Set `SECURE_COOKIE=yes` and `PROXIES` in `.env`, serve the website over https behind the proxy of your host, and use a PostgreSQL 18 of its own. `npm run migrate` brings the database up to date and can be run as often as you like. Backups are a matter of the host.

## In a container

```
docker build -t website .
docker run --env-file .env website node scripts/migrate.ts
docker run --env-file .env -p 3000:3000 website
```

The image holds the website and the changes to the tables. It runs without administrator rights and never writes to its own disk. `/api/alive` says that this copy still answers, `/api/ready` that it has reached the database and may get visitors. When it is told to stop, it finishes the requests that are open.

For a release without a break, tell the build which version it makes and which one is running until now:

```
docker build -t website:2 --build-arg VERSION=2 --build-arg BEFORE=website:1 .
```

Every script of a page then has `?dpl=2` behind its address. While both versions are running, send these requests to version 2 and those with another number to version 1.

## Limits

- The database trusts the website once, at sign-in. After that every request must come with a live session.
- Card payment works in test mode only. For real money the company needs its own Stripe account, and the check in `src/server/cards.ts` that refuses such keys has to be changed on purpose.
- Refunds are made on the card company's website. The office is told when a payment does not fit its invoice.
- Messages to customers are written to a list and not sent as emails.
- A payment always covers the whole invoice. Payment in parts is not possible.
- Customers cannot open an account themselves. The branch gives it to them.
- Sign-in links are shown to the person who makes them, who sends them on. The website sends no email.
- An email address belongs to one account. A customer with houses in two branches needs two addresses.
- Opening hours, the five branches and the kinds of work are set in the database and have no page.
- The board refreshes every 3 seconds and the overview every minute. Nothing is pushed.
- The load test ran on the same computer as the website and the database. The way through the internet comes on top of its times.
- Fingers scroll the board and do not drag. On a phone or tablet, bookings are made and moved with the form.
- On the night in November when the clock goes back, a time between 1 and 2 AM is read as the later one. The branches are closed then.
