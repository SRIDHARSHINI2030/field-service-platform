# The live demo

This branch, `live-demo`, is the platform of `main` with a mode in which strangers can look around. `main` stays the version a company would run.

## What is different

- The first page has a button for each role. A button signs in with a normal account through the normal sign-in. There is no second way in.
- A notice on every page says that company and data are made up, that all visitors share them, and that nobody should enter real names or numbers.
- Changing a password, and changing or turning off an account that is already there, is switched off. Otherwise the first visitor could lock out all the others. Adding people still works.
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
| `DATABASE_ADMIN_URL` | the address from the database host, kept only there |

## Tests

```
npm run live:build          (with DEMO set to yes)
npm run test:live
```

They start the demo on a database whose owner has the same rights as at the database host, and use it like a visitor. With a tenth of a processor and 512 MB of memory, which is what the free server has, the first page came 15 seconds after the start, and the website used 211 MB at most.
