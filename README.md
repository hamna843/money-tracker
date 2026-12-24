# Money tracker

A small website for tracking income, spending, three bank accounts and savings goals. Plain HTML, CSS and JavaScript with nothing to install or build.

## Put it on GitHub Pages

1. On GitHub, create a new **public** repository, for example `money-tracker`. (Pages on a private repository needs a paid plan.)
2. Choose **uploading an existing file** and add `index.html`, `style.css`, `app.js`, `calc.js` and `README.md`. Commit.
3. Open **Settings → Pages**. Under **Branch**, pick `main` and `/ (root)`, then **Save**.
4. After a minute or two the site is at `https://YOUR-USERNAME.github.io/money-tracker/`.

## Your data

- The website is public, but your numbers are not in it. They are saved only in the browser you use.
- Anyone who can use your browser profile can open the page and see them. There is no password.
- Devices do not share data. Use **Settings → Export backup** and **Import backup** to move it.
- Clearing browser data deletes everything, so export a backup regularly.
- Never upload a `money-backup-*.json` or `money-entries-*.csv` file to this repository.
- "Get today's rates" asks frankfurter.dev for USD and EUR rates. It sends none of your figures.

## How it counts

- Transfers between your own accounts are not income or spending. If less arrives than was sent in the same currency, the difference is counted as a fee.
- Money in a savings account can be set aside for a goal. The goal shows its value at your saved exchange rate.
- "What to move" compares each everyday account with its unpaid bills and remaining budgets this month. It never suggests using money set aside for a goal.
