const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { sign, requireAuth } = require('../middleware/auth');
const router = express.Router();

const valid = (e, p) =>
  typeof e === 'string' && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) &&
  typeof p === 'string' && p.length >= 8;

router.post('/signup', (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const { password } = req.body;
  if (!valid(email, password))
    return res.status(400).json({ error: 'Enter a valid email and a password of at least 8 characters.' });
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email))
    return res.status(409).json({ error: 'Email already registered.' });
  const hash = bcrypt.hashSync(password, 10);
  const id = db.prepare('INSERT INTO users (email, password_hash) VALUES (?, ?)').run(email, hash).lastInsertRowid;
  res.status(201).json({ token: sign({ id, email }) });
});

router.post('/login', (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user || typeof req.body.password !== 'string' || !bcrypt.compareSync(req.body.password, user.password_hash))
    return res.status(401).json({ error: 'Invalid email or password.' });
  res.json({ token: sign(user) });
});

router.get('/me', requireAuth, (req, res) => res.json({ id: req.user.id, email: req.user.email }));

module.exports = router;
