# Skyline Homes – Society Manager

Housing society management with built-in accounts, in one Next.js app on MySQL.

- **Society:** first-time setup wizard (project, Kanal, plots, categories, features), plot grid, bookings (Application + Membership + Oath + Payment Plan in one form), manager approval, installment schedules, receipts (3 copies), collections and society reports.
- **Accounts:** the same workflow as the old PHP app: CPV, CRV, BPV, BRV, JV → Pending Vouchers → Authenticate (Yes / Cancel) → Search & ReOpen with a reason → Reopened Vouchers, Deleted Logs, Error Logs, Charts of Accounts (Main → GL → GSL), Finance Reports.
- **Accounts under your control:** each society screen shows a suggested accounting entry that voucher users can change. The voucher goes to Authenticate Vouchers. No account or entry is created automatically.
- **Users & roles:** Super Admin, Manager, Sales officer, Cashier, Accountant, Viewer. Tick what each role can do.

## 1. What you need

- Node.js 20 or newer
- MySQL 8 or MariaDB 10.4+

## 2. Install

This app uses **mysql2 with plain SQL**. There is no Prisma, so `npx prisma …` commands are not needed.

```bash
# 1. settings: copy the example, then put your MySQL user/password in DATABASE_URL
copy .env.example .env        # Windows  (Mac/Linux: cp .env.example .env)
#    XAMPP default (root, no password):  DATABASE_URL="mysql://root:@localhost:3306/skyline"

# 2. install packages
npm install

# 3. create the database and all tables (MySQL must be running)
npm run db:migrate

# 4. build and run
npm run build
npm start                     # http://localhost:3000
```

Instead of step 3 you can use phpMyAdmin: create a database `skyline`, then Import → `database/schema.sql`.

Open the site. The first visit asks you to create the **Super Admin**, then runs the **setup wizard**.

For development use `npm run dev`.

### Running on a server
- Keep it running with PM2: `npm i -g pm2 && pm2 start npm --name skyline -- start && pm2 save`.
- Put it behind Nginx/Apache with HTTPS. Login cookies are `secure` in production, so the site must be on **https**. For a quick test over plain http only, set `INSECURE_COOKIE=1` in `.env`.
- Back up the MySQL database daily (`mysqldump skyline > backup.sql`).

## 3. How accounts work (same as the PHP app)

| Voucher | Each item you add | Automatic second line |
|---|---|---|
| CPV – Cash Payment | Debit the account | Credit Cash in Hand |
| CRV – Cash Receipt | Credit the account | Debit Cash in Hand |
| BPV – Bank Payment | Debit the account | Credit the chosen bank |
| BRV – Bank Receipt | Credit the account | Debit the chosen bank |
| JV – Journal | Debit **or** Credit, as you choose | – |

`A_T` status, same meaning as before: empty = Pending, `Forward` = waiting for authentication, `Yes` = authenticated, `Cancel` = sent back to the maker, `Trashed`, `Reopened`.
Submitting needs at least 2 lines and Debit = Credit. Blocked submissions are written to **Error Logs**.
Reports count **authenticated vouchers only**.

Account codes used in the suggested entries (you can change any line):

| Code | Account |
|---|---|
| 2001001 | Cash in Hand |
| 2000000–2000999 | Banks (add each bank here; first one is 2000001) |
| 3100000–3199999 | Customer files (create one GSL per file yourself) |
| 3004000–3004999 | Commission payable (create one GSL per agent yourself) |
| 5001001 / 5001002 | Plot sales – residential / commercial (used in suggestions) |
| 5002001 / 5002002 / 5002004 | Registration / transfer fees, cancellation income (used in suggestions) |

## 4. Accounting entries: you choose them

Nothing is posted to Accounts behind your back, and no account is created automatically.

- **Accounts:** create GLs and GSLs yourself in **Charts of Accounts**. Each file (person + plot) should have its own GSL so its ledger shows the full history. A GL **CUSTOMER FILES (ADVANCES) 3100000** is ready for this. The booking page has **Link or create account**.
- **Entry box:** every society screen that moves money or changes a file has an **Accounting entry** box: approve sale, receive payment, pay commission, cancel, refund and transfer fee. It shows suggested Dr/Cr lines. Users with **Make vouchers** can change any account, amount or line. Others see the suggestion and can post it as it is or untick **Post entry now**.
- **Voucher type:** set from the accounts used. A cash line makes a CRV/CPV, a bank line a BRV/BPV, anything else a JV. The voucher goes to **Authenticate Vouchers** (status Forward) and counts in reports only after it is authenticated, the same as manual vouchers.
- **Posting later:** a record saved without an entry shows **Post entry**. Use it on receipts, refunds, commission payments, commission earned, sale and cancellation.

Suggested entries (all editable):

| Event | Suggested entry |
|---|---|
| Receipt: cash / bank | Dr Cash in Hand or Bank · Cr File account |
| Receipt: **adjustment (JV)**, e.g. a car taken in down payment | Dr the account you pick (e.g. Vehicles received) · Cr File account |
| Registration fee | Dr Cash or Bank · Cr File account |
| Transfer fee | Dr Cash or Bank · Cr the buyer's new file account |
| Sale (optional, off by default) | Dr File account · Cr Plot Sales |
| Commission earned (when the down payment is complete) | Dr Commission expense · Cr Agent's account |
| Commission paid | Dr Agent's account · Cr Cash or Bank |
| Cancel file | Dr File (deduction + fees) · Cr Cancellation Income / Registration Fees / Transfer Fees; reverses the sale entry and commission entries if they were posted |
| Refund | Dr File account · Cr Cash or Bank |

- **Transfer:** keeps the same file account; you can rename it to the new owner, and its history stays.
- **Resale:** after a cancellation the plot is Available and is booked again as a new file.
- **Possession:** Eligible (all paid, including the possession fee) → Letter issued → Handed over.
- **Commission:** each booking can have a marketing company and a sales executive, each with a % of the net plot price. Commission payable is worked out from the records: earned − reversed − paid.

**Upgrading an existing database:** run the migrations in `database/migrations/` in order, each once (`002_…`, then `003_…`). A fresh install from `schema.sql` already includes them.

### Vouchers made directly in Accounts
A CPV/CRV/BPV/BRV/JV made in Accounts that credits or debits a file account (e.g. 3100001 · SLH0001 · Plot 1 · ali) also updates that file's payment schedule **once it is authenticated**. A credit marks installments paid (oldest first), and a debit (money paid back) un-pays them (newest first). It shows in the file's Receipts list as "From Accounts". If the voucher is reopened, its effect is undone until it is authenticated again. While a voucher is waiting, the file shows it under "Made in Accounts, not counted yet".

### Theme
Project settings → **Theme**: choose a ready-made colour set or your own main and highlight colours (with a live preview), and upload a **logo** (sidebar, login page, receipts, vouchers and forms) and an **icon** (browser tab). PNG, JPG, WEBP or ICO; SVG is refused because it can carry scripts. Images are checked by their content, not their file name, and stored in the database.

Commission paid by a CPV/BPV made directly in Accounts (Dr agent account / Cr cash or bank) counts as paid on the agent once authenticated, just like plot files.

### Notification bell
The bell next to the project name shows important activity by **other** users, with a red count of new items (checked every minute):
- **Bookings** (users who can view customers): new, approved and rejected bookings, cancelled and transferred files, possession.
- **Payments** (users who receive or view payments): payments received, refunds and commission paid, each with the amount, file and customer.
- **Vouchers** (authenticators): vouchers waiting for authentication.
- **Admins only** (Users & roles permission): deleted vouchers and deleted voucher lines (with what they contained), reopened vouchers, new users, access changes, and accounts locked after wrong passwords.

Click an item to open the receipt, booking or log. **Mark all as read** clears the count, and **See all** opens the Notifications page (90 days, filter by type, print or Excel).

### File numbers per block
The registration prefix (e.g. `SLH/`) is followed by the block's code: a plot sold in Block A gets `SLH/A/0001`, in Block B `SLH/B/0001`; each block counts on its own. Block codes are set in the setup wizard and can be changed in Project settings → Phases & blocks.

### Reservations
On the plot map, **Reserve for someone** holds an available plot for one person until a date (with optional CNIC, phone and token amount). Only that person can book it until then: **Book for …** opens the booking form already filled in. Reservations can be extended or cancelled, and when the date passes the plot is free again by itself. Bookings → **Reservations** lists them all. Permission: "Reserve plots for a person" (Manager and Sales officer have it).

### Sub-accounts (GL → GSL → sub-account)
Charts of Accounts → open a GL → **+ Sub-account** next to a GSL (or pick "Sub-account of …" on the Add GSL form). Example: ADMIN EXPENSES (GL) → Site engineers (GSL) → Engineer Ali Raza, Engineer Bilal Khan. Each sub-account is a normal account with its own code, so vouchers, ledgers and reports work as usual.
- A GSL with sub-accounts becomes a **group**. Vouchers go to its sub-accounts (the group is not offered in the account pickers). Any balance it already had stays on it.
- Pickers, voucher lines and printed vouchers show "Site engineers › Engineer Ali Raza".
- Chart of Accounts shows the group total. The group's ledger lists the entries of all its sub-accounts. Trial balance, balance sheet and P&L (GSL level) show a "group total" row with its sub-accounts under it; totals count each account once.
- Cash, bank, customer file, agent and system accounts cannot get sub-accounts, so automatic entries keep working. Sub-accounts cannot have their own sub-accounts.

### JV entry
A JV item is a **Credit entry** and a **Debit entry** together (credit first). The debit side copies the credit amount and description until you change them, and **+ Add both entries** adds both lines. Each line can still be edited or deleted on its own.

### Customer profile picture and CNIC picture
On **New booking** (Customer section) and any time later in the **Pictures** card on the customer's page (the booking page shows the pictures with a **Change pictures** link). Pictures are made smaller in the browser before upload. The profile picture is shown on the customer page and printed on the Application form; the CNIC picture is printed in the CNIC box of the Membership form. Only signed-in staff can see them.

### Reversing a wrong receipt
Booking page → Receipts → **Reverse** (permission "Reverse wrong receipts"; Super Admin has it, give it to other roles in Users & roles). A reason is required. The app:
- adds a minus receipt linked to the original (both stay in the history; totals and reports net to zero),
- makes the instalments it paid unpaid again,
- its voucher: not authenticated yet → moved to Deleted Logs; authenticated → a reversal JV (every line swapped) goes to Authenticate Vouchers.
Then receive the payment again with the right amount, account or mode. Receipts that came from a voucher made in Accounts are fixed by reopening or trashing that voucher instead (the file follows it).

### Opening balances
Charts of Accounts → **⋯ More** on an account → **Opening balance** (amount, Debit or Credit, date, narration), or fill "Opening balance (optional)" when adding a GSL. It is made as a JV against **Opening Balances** (created automatically under OWNERS CAPITAL), so the trial balance still agrees, and it goes to Authenticate Vouchers like every voucher.

### Deleting GL and GSL
Off by default. Turn it on in **Project settings → Accounts**. Then Charts of Accounts has working Delete buttons (GL: next to Rename GL; GSL: in **⋯ More**). Only never-used accounts can be deleted: no voucher lines, no sub-accounts, not a customer file, agent, system or Opening Balances account; a GL only when it has no accounts. Turn it off again when you are done.

### Double-click protection
Every form locks its buttons (with a small spinner) while it saves, so a double click cannot save twice.

### Account ledger popup
On a voucher (the voucher page and its print view), click an account (A/C) to see its ledger in a small window: balance, totals, the last 100 entries and any vouchers not yet authenticated. Needs the Finance Reports permission.

### Transferring a file
**Transfer file** on an approved booking. The seller's account (GSL) is **not changed**, so it keeps their full history. The buyer gets a **new account**, created automatically (next free code under the customer files GL, named "SLH/A/0001 · Plot 1 Block A · buyer"). The transfer fee is credited to it, and the file continues on it for the remaining balance. The booking page lists the previous owners' accounts with a Ledger link.

On the transfer form choose **Continue the same plan** or **Change the plan**. "Change the plan" opens the new plan page right after the transfer.

### Changing the instalment plan
**Change plan** on an approved booking (permission: transfer files, or change plot price). Paid instalments and the down payment stay as they are. A part-paid instalment is closed at what was paid. Everything unpaid is replaced by a new plan: start date, optional advance, number of months, half-yearly amount, possession fee, optional fixed monthly amount. A preview shows each payment before you save.

### Society profile and buying more land
Menu **SOCIETY → Society profile** (`/society`): total land, land cost, plots sold and left, your measures (sq ft in a Marla, Marla in a Kanal), and the land used for masjid, park, roads, wastage and so on, in Kanal, Marla, Acre or Sq ft.

The land is kept as a list of **land purchases**. The land entered in the setup wizard is the first one, "Original land". Total land and land cost are always the sum of the purchases.

**+ Buy more land** records a new purchase at its own price: date, area, price paid, seller. In the same step you can
- add new plots, in an existing block (numbers continue after its last plot) or in a new block (with its own file numbers, e.g. SLH/C/0001),
- add the roads, wastage and other land uses that come with it,
- tick "Make voucher now" to send a CPV (Dr Land, Cr Cash or Bank) to Authenticate Vouchers.

A purchase can be edited later. It can only be deleted if it added no plots, and the only purchase can never be deleted.

### Changing the price on a booking
Users with "Change plot price on a booking" (Manager; Super Admin) can change the plot price and development charges for one booking on the booking form. The change is marked on the form and logged; the category's list price stays the same.

## Database updates, backup and reset

The database is built from the numbered files in `database/migrations` (001_base.sql, 002…, 010…). Each one runs **once**; the `schema_migrations` table remembers which ran. A database made before this existed is recognised automatically (no need to run anything by hand).

**After uploading new code:** open **Database** in the menu (Super Admin) and press **Apply updates**, or run `npm run db:migrate`. Then `npm run build` and restart.

| Command | What it does |
|---|---|
| `npm run db:migrate` | create the database, or apply the updates not run yet |
| `npm run db:status` | list the update files and whether they ran |
| `npm run db:backup` | save a full backup in the `backups` folder |
| `npm run db:reset` | **delete all Skyline data** and run every update again (asks you to type RESET ALL DATA; saves a backup first) |

The **Database** page has the same: update status and **Apply updates**, **Download backup** (.sql to restore with phpMyAdmin → Import), and **Reset database** (type RESET ALL DATA and your password; a backup is saved in `backups/` first; afterwards you create the Super Admin and run the setup). Tables of other apps in the same database are never touched. On a live server you can switch reset off with `DISABLE_DB_RESET=1` in `.env`.

`database/schema.sql` is all the update files in one, for a manual import into an empty database.

## Editing after setup

- **Society profile:** measures, land purchases (edit price, area, seller) and land uses.
- **Project settings:** project details,
  **plots per category** (raise the number to add plots with the next numbers in the block, lower it to remove free never-booked plots; the project's total plots always equals the real count), blocks (rename, code, delete an empty block), categories and prices (add, edit, delete one with no plots), features (add, edit, delete an unused one), theme.
- **Plots:** edit any plot; add plots; delete a plot that was never booked.
- **Customers:** **Edit customer details** on the customer page (or **Edit customer** on a booking). If the name changes, the customer's file accounts are renamed too. Permission: "Edit customer details".

## 5. User access and the audit log

**Access.** Each user has a role (Users & roles → Roles), and each role is a list of ticked permissions. To change one person without touching their role, open **Users & roles → Access & log** for that user. Every permission there can be set to:
- **From role**: follows the role (the default)
- **Allow**: this user gets it even if the role does not
- **Deny**: this user loses it even if the role has it

Permissions are fine-grained. For example, each voucher type (CPV, CRV, BPV, BRV, JV) is separate, and so are authenticate, reopen, trash, chart of accounts, finance reports, receiving vs viewing payments, cancel, refund, transfer, commission payment, settings and the audit log. The menu shows only what the person may use, and every page and action checks again on the server.

**Audit log** (menu → Audit log, permission "View audit log"). The log records:
- every sign-in, including failed attempts, with the IP address and browser
- every action: who did it, when, what they entered (passwords are never stored), and whether it succeeded, failed (with the error), or was denied
- every printed or viewed document (receipts, vouchers, forms)

You can filter by date, user, action, result and text, and print the log or export it to Excel (CSV). Each user's access page also shows their last 25 activities.

## Security

- **Brute-force protection:** 5 wrong passwords for a username within 15 minutes lock that account for 15 minutes (the screen warns when 2 attempts are left). 20 failed sign-ins from one IP address within 15 minutes block that address for 15 minutes. Every wrong attempt is also slowed down, and an unknown username gets the same answer and timing as a wrong password. The Super Admin can **Unlock now** from Users & roles → Access & log.
- **Sessions:** the login cookie is httpOnly, SameSite=Strict, and Secure on https; it lasts 8 hours. Changing or resetting a password, disabling a user, or **Sign out on all devices** ends that user's other sessions straight away.
- **Clean input:** every submitted form is cleaned on the server before use. HTML tags, `javascript:` links and invisible control characters are removed, and lengths are limited (passwords are left as typed). React also escapes everything it displays, and Excel exports cannot run formulas hidden in data.
- **Browser protection headers:** a Content-Security-Policy (only this site's scripts, no plugins, forms post only to this site), no framing (stops clickjacking), nosniff, a strict referrer policy and HSTS on https.
- **Database:** every query uses parameters (no SQL injection). Passwords are stored as bcrypt hashes.
- **AUTH_SECRET** must be a long random value; sign-in is refused while it is missing or still the example. `npm run db:setup` writes a strong one into `.env` for you.

Server actions also only accept requests from this site's own pages (Next.js checks the Origin header), which protects against CSRF.

### Upgrading an existing database
Run the migrations you have not run yet, in order:
```bash
mysql -u root -p skyline < database/migrations/002_commission_cancel_transfer_possession.sql
mysql -u root -p skyline < database/migrations/003_manual_posting.sql
mysql -u root -p skyline < database/migrations/004_access_and_audit.sql
mysql -u root -p skyline < database/migrations/005_security_departments.sql
mysql -u root -p skyline < database/migrations/006_voucher_payments.sql
mysql -u root -p skyline < database/migrations/007_theme_agent_vouchers.sql
mysql -u root -p skyline < database/migrations/008_notifications.sql
mysql -u root -p skyline < database/migrations/009_blocks_reservations_land.sql
mysql -u root -p skyline < database/migrations/010_customer_edit.sql
mysql -u root -p skyline < database/migrations/011_units_and_plot_counts.sql
mysql -u root -p skyline < database/migrations/012_land_purchases.sql
mysql -u root -p skyline < database/migrations/013_transfer_accounts.sql
mysql -u root -p skyline < database/migrations/014_subaccounts_photos.sql
mysql -u root -p skyline < database/migrations/015_cnic_picture.sql
mysql -u root -p skyline < database/migrations/016_payment_reversal.sql
```
Easier: `npm run db:migrate` (or **Database → Apply updates** in the app) runs only the ones you are missing.
A new install only needs `schema.sql`, which already includes them.

## 6. Project layout

```
database/schema.sql          all tables + default roles, departments, chart of accounts
src/lib/db.ts                MySQL connection (parameterised queries, transactions)
src/lib/accounts.ts          voucher rules, balances
src/lib/society.ts           booking approval, receiving payments
src/lib/files.ts             commission, cancel & refund, transfer, possession
src/lib/plan.ts              payment-plan maths (used by the form and the server)
src/app/(app)/accounts/      CPV…JV, Pending, Authenticate, Search, Reopened, COA, Finance Reports, logs
src/app/(app)/…              dashboard, plots, bookings, customers, collections, reports, users, settings
src/app/print/…              Application, Membership, Oath, Payment Plan, Receipt, Voucher
```

## 7. Old dealership accounts

The `fin_` tables keep the same names and code structure as the PHP app (`fin_mainaccounts`, `fin_gl`, `fin_gsl`, `fin_dept`, `fin_vch_mas`, `fin_vch_chld`). Skyline starts with fresh books. If you ever need to bring old vouchers across, they map column-for-column. One difference: old cash lines used code `2001000`; here Cash in Hand is `2001001`.
