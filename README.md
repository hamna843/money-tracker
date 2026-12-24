# Money tracker

A small website for tracking income, spending, three bank accounts and savings goals. Plain HTML, CSS and JavaScript with nothing to install or build.

## Put it on GitHub Pages

1. On GitHub, create a new **public** repository, for example `money-tracker`. (Pages on a private repository needs a paid plan.)
2. Choose **uploading an existing file** and add `index.html`, `style.css`, `app.js`, `calc.js` and `README.md`. Commit.
3. Open **Settings → Pages**. Under **Branch**, pick `main` and `/ (root)`, then **Save**.
4. After a minute or two the site is at `https://YOUR-USERNAME.github.io/money-tracker/`.

## Your data

- The website is public, but your numbers are not in it. They are saved only in the browser you use.
- They are encrypted with your password (AES-256, key made with PBKDF2). There is no reset: a forgotten password means the data is lost.
- The sign-in protects your data, not the page itself. Anyone with the link sees a sign-in or setup page with none of your data.
- Devices do not share data. Use **Settings → Export backup** and **Import backup** to move it.
- Clearing browser data deletes everything, so export a backup regularly.
- Never upload a `money-backup-*.json` or `money-entries-*.csv` file to this repository.
- The page makes no connections to other services.
- Backups are locked with the password in use when they were made. CSV files are not locked.

## How it counts

- Transfers between your own accounts are not income or spending. If less arrives than was sent in the same currency, the difference is counted as a fee.
- All amounts are in forint. Money in any account can be set aside for a goal.
- Each goal with a due date is split evenly over the months left, counting this one. The savings account needs that amount each month, Erste needs its bills, and Revolut needs its budgets.
- The checklist splits each month's pay: a full month of bills and daily money is kept back, then goals are filled in order. If pay is too low for the planned amount, the rest is spread over later months.
- The page cannot move money. Ticking a box records a transfer you made in your bank app.
