# Security

What is protected here: names, addresses and phone numbers of customers, what they owe, and the plan of the day. The people to keep out are strangers on the internet, customers who are curious about other customers, and staff who want to see more than their branch.

## Who may do what

`src/server/permissions.ts` says for each page and route who may use it. Which rows a person can touch is decided in the database (`db/003_row_rules.sql` and the files after it). A mistake in the website's code therefore shows nothing extra. `tests/rows.test.ts` and `tests/browser/roles.spec.ts` try every kind of user on every table, page and route, and they read the lists from the database and the code, so nothing new can be forgotten.

## Accounts and passwords

- The owner adds staff, a branch adds its customers. Nobody types in a password for somebody else. The person gets a link that works once and for seven days, and chooses a password with it.
- The code in the link stands after a `#`. Browsers do not send that part, so it is in no log. The database keeps only a hash of it.
- A password has 12 characters or more and is not on the list of common ones in `assets/common-passwords.txt`. There are no other rules. It is stored with scrypt (N = 131,072, r = 8, p = 1).
- A session lasts 12 hours. It ends when the person signs out, signs in again in the same browser, chooses a new password somewhere else, or when the account is turned off.

### Somebody who guesses passwords

From one network address, 5 tries for one account and 50 in all are looked at in 15 minutes. Then the address has to wait. The count is taken in the database before the password is checked, so sending a hundred tries at once does not help. The right password clears the count for that account.

An account itself is never locked. If it were, anybody could keep a dispatcher out by guessing wrong on purpose. Somebody with very many addresses can still try 5 passwords from each of them, and against that stand the 12 characters and the list of common passwords.

The address comes from the header that the proxy in front of the website writes. `PROXIES` in `.env` says how many proxies there are. Without a proxy a visitor could write anything into that header, so on a real address the website must stand behind one. Every common host does that.

## What the boxes accept

The rules are checked on the server for each request, whatever the browser allowed. They stand next to the routes in `src/app/api`, and the shared ones in `src/lib/lines.ts` and `src/server`.

| What | Rule |
|---|---|
| Name | 1 to 100 characters |
| Email | an email address, 200 characters at most, one active account for each |
| Phone | 7 to 25 digits, spaces and `( ) + . -` |
| Street, city | 1 to 200 and 1 to 100 characters |
| Request of a customer | kind of work from the list, today or later, 1,000 characters at most |
| Booking | technician who works for the branch that day, inside opening hours, free |
| Work done | 1 minute to 24 hours, notes up to 4,000 characters, parts from the list, 1 to 999 pieces |
| Line of a quote or invoice | 1 to 50 lines, amount 1 to 100,000, price 0 to $100,000 |
| Payment without a card | the whole amount, by check, cash or bank transfer, on a day between sending and today |
| Sales tax | 0 to 25 %, three digits after the point |
| Hour of work, drive | up to $1,000, up to 240 minutes |
| Everything that is sent | 100,000 characters at most, messages from the card company 500,000 |

## Packages with known holes

`npm audit` runs with every push. A serious hole in a package that the website runs with is closed within 7 days, every other one within 30 days. All versions are pinned, and once a month they are brought up to date and all tests are run.

## Check against OWASP ASVS 5.0.0, level 1

Done on December 26, 2026. The standard has 70 items on level 1. 49 are met, 18 do not apply, and 3 depend on the host and are open until there is a real address. Before this check 12 of the 49 were missing.

| Item | About | Result |
|---|---|---|
| 1.2.1 to 1.2.3 | Text shown as text, in pages, addresses and scripts | Met. `attack.spec.ts` puts scripts into four boxes |
| 1.2.4 | Values never become part of the SQL | Met |
| 1.2.5, 1.3.1, 1.5.1 | System commands, formatted text from users, XML | Do not apply, there are none |
| 1.3.2 | No code made from text | Met |
| 2.1.1 | Rules for input are written down | Met, was missing. The table above |
| 2.2.1, 2.2.2 | Input is checked, and on the server | Met |
| 2.3.1 | Steps only in their order | Met. The database refuses a wrong step |
| 3.2.1, 3.2.2 | The browser never takes data for a page | Met |
| 3.3.1 | Cookie only over https, with a protected name | Met, was missing |
| 3.4.1 | https is remembered by the browser | Met, was missing |
| 3.4.2 | No other website may read answers | Met |
| 3.5.1 to 3.5.3 | No other website can send something in a person's name | Met |
| 4.1.1 | Each answer says what it is | Met |
| 4.4.1 | WebSocket | Does not apply |
| 5.2.1, 5.2.2, 5.3.1 | Uploaded files | Do not apply, nothing can be uploaded |
| 5.3.2 | No file names from users | Met |
| 6.1.1, 6.3.1 | Limit on guessing, and how it works | Met, was missing |
| 6.2.1 to 6.2.4 | Length, changing it, asking for the old one, common ones | Met, was missing. Nobody could choose a password before |
| 6.2.5 to 6.2.8 | No other rules, hidden while typing, pasting allowed, taken as typed | Met |
| 6.3.2 | No accounts that everybody knows | Met. A new system has no account at all |
| 6.4.1, 6.4.2 | First password, no secret questions | Met |
| 7.2.1 to 7.2.3 | Sessions are kept and checked on the server, long random keys | Met |
| 7.2.4 | A new key for each sign-in, the old one ends | Met, the second half was missing |
| 7.4.1, 7.4.2 | Signing out and turning an account off end the session | Met |
| 8.1.1, 8.2.1, 8.2.2, 8.3.1 | Who may do what, per page and per row, on the server | Met |
| 9.1.1 to 9.1.3, 9.2.1 | Tokens that carry data | Do not apply, a session key means nothing by itself |
| 10.4.1 to 10.4.5 | OAuth server | Does not apply |
| 11.3.1, 11.3.2 | Encryption done by the program itself | Does not apply |
| 11.4.1 | Only good hash functions | Met. SHA-256, HMAC with SHA-256, scrypt |
| 12.1.1, 12.2.1, 12.2.2 | TLS versions, https only, a trusted certificate | Open. The host does this. To be checked when there is an address |
| 13.4.1 | No Git folder or settings on the website | Met |
| 14.2.1 | No secrets in addresses | Met. The words of a search are in the address of the result page, so that "back" works |
| 14.3.1 | Nothing left in the browser after the session | Met, was missing |
| 15.1.1 | Time limits for updates are written down | Met, was missing |
| 15.2.1 | No package is past its time limit | Met. 0 known holes on December 26, 2026 |
| 15.3.1 | Only the fields that are needed go out | Met |

## Known and not done

These belong to level 2 or to the running of the system.

- Next.js writes small scripts into its pages, and the rules for the browser allow all scripts of that kind. Stricter rules need a key for each page.
- There is no second step at sign-in, such as a code from a phone.
- Wrong passwords are counted, but nobody is told about them.
- Backups, alerts and protection against floods of requests are matters of the host.
