# My To-do list

Basic Trello-style app. Email/password signup and login, multiple private boards per user, and add/rename/delete lists on each board, and add/edit/delete cards in each list, with drag-and-drop to reorder or move cards (order is saved). Light and dark mode (follows your system, with a switch). Each card has a details dialog: priority (low, medium, high), description, due date, labels and a checklist.

## Run
```
npm install
cp .env.example .env   # optional; set JWT_SECRET
npm start
```
Open http://localhost:3000. Stack: Node, Express, SQLite, plain HTML/CSS/JS.
