# My To-do list

A small Trello-style board app. Node, Express, SQLite and plain HTML/CSS/JavaScript (no frontend framework, no build step).

## Features

- **Accounts:** sign up with your name, email and password. The app says "Hello <name>" (click it to change your name).
- **Boards:** create, rename and delete as many boards as you like. Boards are private to you.
- **Sharing:** invite someone to a board by email (if they have no account yet, the invitation waits until they sign up) (the Share button on each board tile, or Members inside a board). They see the invitation in the app and can **Accept** or **Decline**. Roles: **Owner** (everything), **Editor** (edit lists and cards) and **Viewer** (read only), chosen when inviting and changeable by the owner; enforced on the server. Only the owner can rename, delete, invite or change roles. Members can leave, and the owner can remove them.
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
