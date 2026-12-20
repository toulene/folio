# Folio guide

Folio keeps your notes, tasks, projects and databases in one place, on your own computer. This guide covers how to start, how each part works, and a simple routine for getting more done with it.

## Start here

1. Double-click **Folio** on your desktop. It opens in its own window, with no browser needed.
2. Right-click its taskbar icon and choose **Pin to taskbar** to keep it one click away.
3. Leave Folio open or minimised if you want reminders. They cannot fire while it is closed.

Everything saves as you type. There is no save button.

### Your first ten minutes

- [ ] Open **Home** and type a task in the box, such as "Pay rent friday 6pm". Press Enter.
- [ ] Tick a task. It leaves the list.
- [ ] Press `Ctrl K` and type a few letters to jump to any page.
- [ ] Make a page with the plus next to **Private**, then type `/` to see every block.
- [ ] Open **Tasks & projects** and switch between To do, Board and Calendar.

## Pages and blocks

A page is a stack of blocks. Each paragraph, heading, image or database is one block that you can move, colour, duplicate or turn into something else.

- Type `/` to insert a block. Keep typing to filter, for example `/cal` for a calendar.
- Hover a block and drag the dots to move it. Drop it at the right edge of another block to make columns.
- Click the dots for options: turn into, colour, duplicate, move to another page, comment, ask AI.
- Press `Esc` to select a block, or drag across several. Then press Delete, `Ctrl C`, `Ctrl D` or Tab.
- Select text to format it, add a link or leave a comment.

### Typing shortcuts

| Type this, then a space | You get |
| --- | --- |
| `#` `##` `###` | Headings |
| `-` or `1.` | Lists |
| `[]` | To-do |
| `>` | Toggle that folds away |
| `"` | Quote |

Type `---` for a divider, ` ``` ` for code and `$$` for an equation. Wrap text in `**` for bold, `*` for italic and `~~` for strikethrough.

### Links between pages

Type `@` or `[[` and pick a page. The other page then shows a backlink to this one. You can also use `@` for a date, a reminder or a person.

### Synced blocks and buttons

A **synced block** shows the same content in several places. Turn blocks into one, copy it, and paste it on another page. Edit it anywhere and it changes everywhere.

A **button** inserts ready-made blocks, adds a page to a database, or opens a page. A "Start meeting" button that inserts your agenda is a good first one.

## Databases

A database is a list where every row is also a full page. You can look at the same rows in eight ways: table, board, list, gallery, calendar, timeline, chart and form.

- Add a view with the plus next to the view names. Click the current view's name for its options.
- **Filter**, **sort** and **group** belong to a view, so each view can answer one question.
- Click a column name to change its type, calculate totals, or hide it.
- Tick rows to edit or delete many at once.
- In the database's page history you can get back deleted columns and views.

### Properties worth knowing

| Property | Use it for |
| --- | --- |
| Status | Where something is, grouped into to do, in progress and done |
| Date | Due dates, with reminders and repeats |
| Relation | Links rows in one database to rows in another |
| Rollup | Reads across a relation, such as percent of tasks done |
| Formula | Works something out, such as days left |
| Button | Changes the row in one click |

### Formulas

Write `prop("Name")` to read a property. The editor shows the result as you type.

```javascript
if(prop("Due") < today(), "Late", "On time")
dateBetween(prop("Due"), today(), "days")
prop("Tasks").filter(current.prop("Status") == "Done").length()
```

### Templates, repeats and automations

- Open the arrow beside **New** to create a template. A template can be the default, or repeat every day, weekday, week or month.
- A date can repeat. When you finish the task, the next one is created.
- The lightning icon opens **automations**. Choose a trigger (a page is added, or a property changes) and what happens next (set a property, add a page, send a notification).
- Repeats and reminders run while Folio is open. If it was closed, they catch up when you next open it.

### Forms

Add a Form view, choose the questions, and turn on **Accept responses**. Each answer becomes a row. To let people on your Wi-Fi fill it in, see "Use it on your phone" below.

## Getting more done

Tools do not make you productive. A small number of habits do, and Folio is set up to support these five.

### 1. Capture at once, sort later

The moment you think of something, put it in the box on **Home**. Write the date in the same line: "call the bank tomorrow 11am". You do not have to hold it in your head, so it stops interrupting you.

### 2. Plan the day in five minutes

Open **Home** each morning. Reschedule what you will not do today, then pick the three tasks that matter most. Do the hardest one first.

### 3. Work in focus sessions

Click the timer at the top right and choose 25, 50 or 90 minutes. Work on one page only. Your focused minutes for the day show on Home.

### 4. Give every project a next step

In **Projects**, link tasks to each project. The progress bar fills as you finish them. A project with no open task is either finished or stuck, so fix it during your review.

### 5. Review once a week

The **Weekly review** task repeats by itself. Open it and work through its checklist. This is the habit that keeps the rest working, so protect those 30 minutes.

> [!TIP]
> Start with only Home and Tasks for the first week. Add projects in week two and habits in week three. A system you use beats a system you admire.

### If you are studying

- Use the **Study planner** template. Rate your confidence in each topic after revising, and the **Revise now** view shows what is due.
- Use the **Study notes** template in Notes. Put questions in toggles, then answer them before you open them.
- Track **Deep work** in the habit tracker and watch the weekly trend, not single days.

### Mistakes that waste time

- Building dashboards instead of doing the work. Change your setup only during the weekly review.
- Too many properties. If you have not used a column in a month, hide it.
- Giving everything a due date. Use one only when being late matters.

## AI

Select text, or type `/ai`, to write, shorten, translate or summarise. Press `Ctrl J` to ask questions across all your pages. Click a database column and choose **AI autofill** to fill it from each page.

AI needs your own Anthropic API key, and Anthropic charges you for what you use. Create a key at platform.claude.com, then add it in **Settings > AI**. Everything else works without it.

## Share, export and back up

- **Share** in the top bar publishes a page as a read-only web page that updates as you edit.
- The three-dot menu exports a page to Markdown, HTML, CSV or PDF.
- The three-dot menu also has **page history**. Every version is kept.
- Your data is in the `data` folder inside the folio folder. **Settings > Data** shows the exact place and opens it.
- **Settings > Data** downloads a backup. Do this once a month, or copy the whole `data` folder to a cloud drive or USB stick.

### Move from Notion

In Notion, open Settings and export all workspace content as Markdown and CSV. In Folio choose **Import** and drop the zip. Pages, databases, images and links come across. Comments and database views do not.

### Get reminders on your phone

Folio can send your reminders to your phone through ntfy, a free app.

1. Install **ntfy** from the App Store or Google Play and allow notifications.
2. In Folio, open **Settings > Phone** and turn on phone reminders.
3. In ntfy, tap the plus, type the topic name Folio shows you, and subscribe.
4. Back in Folio, choose **Send a test**.

Reminders for the next three days arrive even when this computer is off, so open Folio at least every three days. The task name and time pass through ntfy.sh. Keep the topic name private, because anyone who has it can read your reminders.

### Use it on your phone

You can open Folio from any device on your own Wi-Fi. Close Folio, open PowerShell in the folio folder, and run this with a password of your own:

```powershell
$env:FOLIO_PASSWORD = "choose-a-long-password"; node server.js --lan
```

Windows may ask to allow Node.js on private networks. **Settings > Data** then shows the address to open on your phone. Use this on a network you trust, because the connection is not encrypted.

## How it compares with Notion

### Included here, with no plan needed

Unlimited pages, uploads, page history, synced blocks, charts, automations, forms, repeating templates, page verification, page analytics, teamspaces, published pages, and full export.

### Not included

- **Accounts and permissions.** Folio is for one person, or a household sharing one password. People are names you assign, not logins.
- **Two people typing in the same page at once.** Changes sync between devices, but if two edit one page together the last save wins. The other version is kept in page history.
- **Custom web addresses.** Published pages work on this computer or your Wi-Fi, not the open internet.
- **Connections to other services**, such as Slack, Google Calendar or Notion Mail.
- **Company controls**, such as single sign-on, audit logs and user provisioning.
- **Phone apps.** The site works in a phone browser while your computer is on.

## Keyboard shortcuts

| Keys | Action |
| --- | --- |
| `Ctrl K` | Search |
| `Ctrl Alt N` | New page |
| `Ctrl J` | Ask AI |
| `Ctrl \` | Show or hide the sidebar |
| `Ctrl Shift L` | Light or dark |
| `Ctrl D` | Duplicate a block |
| `Ctrl Shift ↑` or `↓` | Move a block |
| `Tab` and `Shift Tab` | Indent and outdent |
| `Ctrl Enter` | Tick a to-do or open a toggle |
| `Ctrl Z` | Undo |

The full list is in **Settings > Shortcuts**.
