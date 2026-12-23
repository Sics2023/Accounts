# Accounts

Tracks project payments, AMC billing and hosting charges, with monthly, project-wise and yearly reports.

## Run it

Needs [Node.js](https://nodejs.org) 22.13 or newer. There is nothing to install.

1. Copy `.env.example` to `.env` and set your email and password.
2. Run `npm start`.
3. Open http://localhost:4600.

`npm test` runs the tests.

## Where the data is

This repo is public, so client names, amounts and sign-in details are never committed.

| What | Where |
| --- | --- |
| Database | `data/accounts.db` |
| Daily copies (newest 30, made when the app starts) | `data/backups/` |
| Sign-in details | `.env` |

To move to another computer, copy the `data` folder and `.env` across yourself. To restore a backup, stop the app and copy the backup over `data/accounts.db`, deleting any `accounts.db-wal` and `accounts.db-shm` beside it.

`npm run import -- data/sheets.json` loads a JSON copy of the sheets into an empty database.

## How the money works

- **Projects**: pending is total cost minus payments.
- **AMC and hosting**: a bill is added in each month it falls due. Payments clear the oldest bill first. A new rate applies to future bills only.
- **Progress**: each project has its own stage, percent complete and current work, edited from the project.
- **Shelved or set aside**: shown, but left out of total pending.
- **Payment log**: a lump sum can be matched to the project payments it covered. Its date then applies to them in reports. Until then it is reported as "Not matched".
- **Years**: April to March by default, or January to December.

## Opening it to the internet

Set `HOST=0.0.0.0` and a strong `APP_PASSWORD`, and serve it over HTTPS. The app refuses to open to the network without a password. The host must run Node.js and keep the `data` folder between restarts.

On cPanel, use **Setup Node.js App** with Node.js 22.13 or newer and `app.cjs` as the startup file. Set `APP_EMAIL` and `APP_PASSWORD` as environment variables there instead of uploading `.env`.

To deploy each push by itself, clone this repo with **Git Version Control** and add a cron job every 5 minutes (change the path to yours):

```
cd /home/USER/accounts-app && a=$(git rev-parse HEAD) && git pull -q --ff-only && [ "$a" != "$(git rev-parse HEAD)" ] && mkdir -p tmp && touch tmp/restart.txt
```
