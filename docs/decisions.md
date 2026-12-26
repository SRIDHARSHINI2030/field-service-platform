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

**Money in whole cents, labor by the minute.** Each line is rounded, then the tax is taken on the sum of the lines. The invoice adds up as printed.

**SQL by hand.** The two rules are the heart of this project and have to be readable. A library that writes the SQL would hide them.

**PostgreSQL 18.7, not 19.0.** 19.0 was five weeks old when this was built.

**TypeScript 6.0.3, not 7.** The code checker that comes with Next.js 16.5 accepts versions below 6.1.

**The board asks every 3 seconds.** A permanent connection would be faster, but free and serverless hosting closes it. The brief asks for 5 seconds.
