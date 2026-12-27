# My To-do list

A small Trello-style board app. Node, Express, SQLite and plain HTML/CSS/JavaScript (no frontend framework, no build step).

## Features

- **Accounts:** sign up with your name, email and password. The app says "Hello <name>" (click it to change your name).
- **Boards:** create, rename and delete as many boards as you like. Boards are private to you.
- **Sharing:** invite a registered user to a board by email (the Share button on each board tile, or Members inside a board). They see the invitation in the app and can **Accept** or **Decline**. Members can edit lists and cards; only the owner can rename, delete or invite. Members can leave, and the owner can remove them.
- **Lists and cards:** add, rename and delete lists; add, edit and delete cards; drag cards to reorder them or move them between lists (the order is saved).
- **Card details:** priority (low, medium, high), description, due date, labels and a checklist.
- **Settings (⚙):** theme (system, light, dark), board layout (columns, grid, rows), list width, density, text size, card buttons, accent color and background. Saved in your browser.

## Run

```
npm install
cp .env.example .env   # optional; set JWT_SECRET
npm start
```

Open http://localhost:3000. Data is stored in `app.db` (created on first start; it is not committed).
