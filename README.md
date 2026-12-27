# My To-do list

A small Trello-style board app. Node, Express, SQLite and plain HTML/CSS/JavaScript (no frontend framework, no build step).

## Features

- **Accounts:** sign up with your name, email and password. The app says "Hello <name>" (click it to change your name).
- **Boards:** create, rename and delete as many boards as you like. Boards are private to you.
- **Sharing:** invite someone to a board by email (if they have no account yet, the invitation waits until they sign up) (the Share button on each board tile, or Members inside a board). They see the invitation in the app and can **Accept** or **Decline**. Roles: **Owner** (everything), **Editor** (edit lists and cards) and **Viewer** (read only), chosen when inviting and changeable by the owner; enforced on the server. Only the owner can rename, delete, invite or change roles. Members can leave, and the owner can remove them.
- **Live updates:** boards, cards, comments, invitations and role changes show up for everyone who has the page open, without reloading (WebSockets). A small green "Live" dot in the header shows the connection; it reconnects by itself. Live messages only say that something changed, never what, so nothing leaks: each browser re-fetches through the normal permission checks.
- **Notifications:** a bell in the header with an unread count. You hear about invitations (and their answers), being assigned, comments on cards you are assigned to or took part in, and role changes or removal. New ones pop up live; click one to jump to it (it is marked read), or "Mark all read". Several comments in a row by one person count once. Notifications say what happened, never the comment text.
- **Home page:** "My tasks" gathers every unfinished card that is due or assigned to you across all your boards (grouped Overdue / Today / Next 7 days / Later / No date, with a tick box to finish a task). Boards can be searched, filtered (All / Mine / Shared with me) and sorted, and each tile shows what is left to do. Progress is collapsible. Your choices are remembered.
- **Assign and comment:** assign a card to people on the board (their initials show on the card; cards assigned to you are highlighted) and discuss it in the comments on the card. Viewers can read comments but not write.
- **Share one task:** open a card and use *Share with people* to give someone just that card (checklist, labels, description and all) as Editor or Viewer, by email, with or without an account. They accept the invitation and it appears under *Shared with me*; they never see the rest of the board.
- **Lists and cards:** add, rename and delete lists (double-click a board, list or card title to rename it in place); add, edit and delete cards; drag cards to reorder them or move them between lists (the order is saved).
- **Card details:** priority (low, medium, high), description, due date, labels and a checklist. **Copy link** gives a link to the card that anyone on the board can open (they are asked to log in first). **Public link** (optional, off by default) lets you share one card read-only with anyone, no account needed; turn it off any time.
- **Settings (⚙):** theme (system, light, dark), board layout (columns, grid, rows), list width, density, text size, card buttons, accent color and background. Saved in your browser.

## Run

```
npm install
cp .env.example .env   # optional; set JWT_SECRET
npm start
```

Open http://localhost:3000. Data is stored in `app.db` (created on first start; it is not committed).

## Email invitations (optional)

By default the app sends no email: an invitation is saved and appears in the app when the person logs in (or signs up with that address). To also email invitations, add these to your `.env` and restart:

```
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=you@gmail.com
SMTP_PASS=your-app-password      # Gmail: turn on 2-step verification, then create an "App password"
MAIL_FROM=My To-do list <you@gmail.com>
APP_URL=https://todo.example.com
```

`APP_URL` is the address the links in the email point to. **It has to be reachable by the people you invite**: `http://localhost:3000` only works on your own computer, so to invite other people the app must be hosted somewhere they can open. Each person can send at most 20 invitation emails an hour. If sending fails, the invitation is still saved and the dialog says so.
