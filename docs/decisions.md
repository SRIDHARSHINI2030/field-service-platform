# Decisions

**Row rules in the database.** Filtering by branch in every query works until one query forgets it. With row-level security a forgotten filter shows nothing extra. The cost is that slow queries are harder to see, so the board is measured with the full data (see below).

**One database role for each kind of user.** Each role has short rules of its own that can use an index. One long rule for all roles, joined with "or", cannot.

**The session is checked by the database.** The website passes the session key and not a user number. A bug in the website cannot name somebody else by mistake, and signing out ends the access at once.

**The booking rule is a constraint, and bookings of one technician are saved one after the other.** The constraint alone never let a double booking through. But when two saves arrived together, now and then each found the other half written and both waited. PostgreSQL needs a second to notice and stops one with a deadlock error. In 3,000 rounds it happened once, and that answer took 1,001 ms. With a lock on the technician's row it did not happen in 3,000 rounds, and the slowest refusal took 11 ms.

**The day is worked out before the search.** The first version of the board converted time zones inside the search for bookings. With row rules on, PostgreSQL may not call that function before it has checked the rule, so it read all 66,816 bookings of the branch to show one day. With the start and end of the day passed in as values, the same board went from 44 ms to 3 ms.

**Both branches can book a lent technician.** The owner lends for days, not for hours, and the home branch often still needs the person for a morning. The booking rule covers all branches, so this is safe. A branch learns only when its shared technician is busy, never why.

**A move carries a version number.** The dispatcher sends the version they saw. If someone else has moved the booking since, the move is refused, and nobody overwrites a change they never saw.

**Locks are always taken in the same order.** A move locks the booking, then both technicians by id, then the job. Two dispatchers who swap two bookings at the same moment therefore never wait for each other.

**Dragging is written by hand, with the form as an equal way.** The browser's own drag and drop does not start on buttons in Firefox. Everything a drag does can also be done with the form, by keyboard or on a phone. While a job is dragged, nothing else on the page moves. In the first version the form opened at that moment and pushed the rows away from under the pointer.

**An accepted quote is a promise.** The invoice takes its lines, prices and tax rate, whatever the work took. The time and the parts that were really used stay on the job, so the office can see both. Without an accepted quote the invoice is drafted from the work. If the office changes an invoice so that it no longer fits the quote, the page says so.

**Sent documents are frozen by the database.** Only the state and three dates may still change on a sent quote or invoice. The rule names what may change and not what may not, so a column that is added later is frozen from the start. A wrong quote gets a new version. A wrong invoice is canceled and copied into a new draft with a new number.

**Quote, answer, cancellation and finishing all lock the job first.** Otherwise a customer could accept version 1 in the same moment in which the office sends version 2, or accept a quote for a job that is just being billed by the hour.

**The payment page belongs to the card company.** No card number ever reaches this website, so there is none to protect.

**Never two open payment pages for one invoice.** Each page can be paid once. Before a new one is opened, the website asks what became of the last one. Requests that arrive together carry the same key, for which the card company gives the same page. This, and not a check afterwards, is why pressing twice cannot take the money twice.

**Messages about payments are not counted.** Stripe says that a message can come more than once and in any order. The payment has one number, and it is saved only once. All other messages about it change nothing. The messages are kept with how often they came, only to look things up.

**The website also asks by itself.** When a customer comes back from the payment page before the message, it looks the payment up. If the customer never comes back, the message does it alone.

**A payment that does not fit is kept and shown.** If money comes in for a canceled invoice or in another amount, the payment is written down and the office is told. It is never dropped, and it never settles the invoice quietly.

**A stand-in for daily work.** Stripe takes new accounts from India by invitation only, and tests must not depend on a connection. The website uses Stripe's own library in both cases, only the address is different.

**Cards only.** The brief asks for card payment. Stripe also offered its wallet Link, and with it a bank payment and Klarna, although only cards were asked for. That showed only in the first run against Stripe itself. The wallet is turned off now, and the stand-in behaves the same way.

**PDF files are drawn from the saved document each time.** Because a sent document cannot change, the file is the same in every byte, so there is no second copy that could differ.

**What the numbers on the overview mean.** Billed is what was sent to customers in the month, with tax and without canceled invoices, whether it is paid or not. A job is late when nobody has started it 15 minutes after the booked time, or when it runs past its booked end. Unpaid counts as old after 30 days. A month and a day begin at midnight of the branch, so an invoice sent at 11:30 PM in Nashville on the last evening of a month belongs to that month, although it is already the next month in Louisville.

**The overview is calculated each time and never stored.** A stored total has to be corrected whenever an invoice is canceled, and one forgotten correction makes it wrong without anybody noticing. With the right indexes the sum over a month is fast enough.

**Late jobs are looked up from the open jobs.** The first version went through the bookings of each branch, which are a quarter of a million rows, and took 200 ms of work in the database. Only a few hundred jobs are open at any time. Starting from those, with an index that holds nothing else, takes 6 ms.

**Links instead of first passwords.** If the office typed in a first password, two people would know it and most would keep it. A link that works once also helps those who forgot theirs, so there is only one way for both.

**Guessing is stopped by address, not by locking accounts.** A locked account is a gift to anybody who wants to stop a branch from working. `docs/security.md` has the numbers.

**People are turned off, not deleted.** Old jobs and invoices need the name. A technician with booked jobs cannot be turned off, so no customer waits for somebody who has left.

**A phone call uses the same form as the website.** The dispatcher fills in what the customer would have filled in. Both end in the same function, so a job from the phone and one from the website cannot differ.

**A payment noted by hand can be taken back, a card payment cannot.** Somebody will click on the wrong invoice one day. A card payment is also known to the card company, so it stays whatever the office thinks.

**New rates count from now on.** A draft keeps the tax rate it was made with, and so does everything after it. An accepted quote is billed as it was accepted.

**Money in whole cents, labor by the minute.** Each line is rounded, then the tax is taken on the sum of the lines. The invoice adds up as printed.

**SQL by hand.** The two rules are the heart of this project and have to be readable. A library that writes the SQL would hide them.

**PostgreSQL 18.7, not 19.0.** 19.0 was five weeks old when this was built.

**TypeScript 6.0.3, not 7.** The code checker that comes with Next.js 16.5 accepts versions below 6.1.

**The board asks every 3 seconds.** A permanent connection would be faster, but free and serverless hosting closes it. The brief asks for 5 seconds.

**A change to the tables steps aside.** A change that needs a table for itself has to wait for the queries that use it, and every new query then waits behind the change. One slow report could stop the whole website that way. So a change gives up after two seconds, lets the others through and tries again a second later. In the test a query runs for six seconds, and nobody else waits longer than two.

**A move of data takes three releases.** During a release the old and the new version work side by side for some minutes, and the new one may be taken back. So a change to the tables must never break the version that is still running. The phone numbers move from a column into a table of their own like this: the first release adds the table, fills it and lets two triggers keep both places the same. The second uses the table. The third takes the column away. Each version works with the tables of the one before and the one after it. For the same reason the first version already takes a second number that only the form of the next one sends. The price is that a release can be taken back by one step, but not by two.

**Ready once, ready for good.** A new copy of the website says that it is ready after the database has answered it the first time, and does not ask again. If the database is gone, it is gone for every copy. Taking all of them away would only replace the website's own message with an empty page.
