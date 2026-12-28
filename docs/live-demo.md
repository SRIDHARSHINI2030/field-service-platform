# The live demo

https://tamberwick-field-service.onrender.com

This branch, `live-demo`, is the platform of `main` with a mode in which strangers can look around. `main` stays the version a company would run.

## What is different

- The first page has a button for each role. A button signs in with a normal account through the normal sign-in. There is no second way in.
- A notice on every page says that company and data are made up, that all visitors share them, and that nobody should enter real names or numbers.
- Changing a password, and changing or turning off an account that is already there, is switched off. Otherwise the first visitor could lock out all the others. Adding people still works.
- The address has a title, a short description and a picture of the board, for people to whom somebody sends the link.
- Card payment uses the stand-in for the card company. Its page appears under `/card/` and takes no card.
- Passwords are stored with a cheaper setting, because they stand on the first page anyway and the free server is small.

All of this happens only when `DEMO` is `yes`, for the build and for the start.

## How it starts

`node scripts/live.ts` needs one secret, `DATABASE_ADMIN_URL`, the address of an empty database.

1. It fills the database with about 6,500 jobs around the present hour, so that some are finished, some are under way and some are still to come. If the data is less than an hour old, it is kept.
2. It starts the stand-in for the card company, which can only be reached from the same computer.
3. It starts the website with an account that owns nothing. The website never gets the address with the owner's rights.

While it is open, it looks every half hour whether the data is older than three hours and nobody has signed in for half an hour. Then it makes everything new.

A database that holds tables which the demo did not make is refused, and nothing in it is changed.

## Settings at the host

| Setting | Value |
|---|---|
| Branch | `live-demo` |
| Build | `npm ci --include=dev && npm run live:build` |
| Start | `node scripts/live.ts` |
| `DEMO` | `yes` |
| `SECURE_COOKIE` | `yes` |
| `PROXIES` | `3` |
| `DATABASE_ADMIN_URL` | the address from the database host, kept only there |

`PROXIES` was found at the real address. With `1`, seven wrong passwords in a row were not stopped, because the last address in the list belongs to the host and changes. With `3`, the sixth try is refused, an address made up by the visitor does not help, and a visitor from another network can still sign in to the same account.

The website runs at Render, free web service in Ohio, and the database at Neon, free PostgreSQL 18 in the same region.

Measured there on December 28, 2026: 20 seconds from the start to the website being ready, with 6,612 jobs made new in that time. After 19 quiet minutes the host had put it to sleep, and the first page stood 16 seconds after the call. Pages came in 0.3 to 0.4 seconds, called from India while the server is in Ohio.

## Tests

```
npm run live:build          (with DEMO set to yes)
npm run test:live
```

They start the demo on a database whose owner has the same rights as at the database host, and use it like a visitor. With a tenth of a processor and 512 MB of memory, which is what the free server has, the first page came 15 seconds after the start, and the website used 211 MB at most.
