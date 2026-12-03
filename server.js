require('dotenv').config();
const express = require('express');
const cors = require('cors');
const mysql = require('mysql2/promise');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');


const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

const db = mysql.createPool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT || 3306,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  ssl: process.env.DB_SSL === 'true'
    ? { minVersion: 'TLSv1.2', rejectUnauthorized: true }
    : undefined,
});

db.query('SELECT 1')
  .then(() => console.log('Connected to MySQL'))
  .catch(err => console.error('MySQL connection failed:', err.message));
function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.replace('Bearer ', '');
  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch (err) {
    res.status(401).json({ error: 'Please log in.' });
  }
}
function requireLecturer(req, res, next) {
  if (req.user.role !== 'lecturer') {
    return res.status(403).json({ error: 'Only lecturers can book rooms.' });
  }
  next();
}



app.post('/api/signup', async (req, res) => {
  const { name, email, password, role } = req.body;

  if (!email || !email.toLowerCase().endsWith('@pwani.co.ke')) {
    return res.status(400).json({ error: 'Use your @pwani.co.ke email.' });
  }
  if (!name || !password || password.length < 8) {
    return res.status(400).json({ error: 'Enter your name and a password of at least 8 characters.' });
  }
  const allowedRoles = ['student', 'class_rep', 'lecturer'];
  if (!allowedRoles.includes(role)) {
    return res.status(400).json({ error: 'Invalid role.' });
  }

  try {
    const passwordHash = await bcrypt.hash(password, 10);
    await db.query(
      'INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)',
      [name, email.toLowerCase(), passwordHash, role]
    );
    res.status(201).json({ message: 'Account created.' });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'That email is already registered.' });
    }
    console.error(err);
    res.status(500).json({ error: 'Server error.' });
  }
});
app.post('/api/login', async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ error: 'Enter your email and password.' });
  }

  try {
    const [rows] = await db.query(
      'SELECT id, name, password_hash, role FROM users WHERE email = ?',
      [email.toLowerCase()]
    );
    const user = rows[0];
    const ok = user && await bcrypt.compare(password, user.password_hash);

    if (!ok) {
      return res.status(401).json({ error: 'Wrong email or password.' });
    }

    const token = jwt.sign(
      { id: user.id, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: '8h' }
    );
    res.json({ token, user: { id: user.id, name: user.name, role: user.role } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error.' });
  }
});

app.post('/api/bookings', requireAuth, requireLecturer, async (req, res) => {
  const { room, day, slot, week, reason } = req.body;
    if (!room || !day || !slot || !week || !reason) {
    return res.status(400).json({ error: 'Fill in room, day, slot, week and reason.' });
  }
    try {
    await db.query(
      'INSERT INTO bookings (room, day, slot, week, reason, booked_by) VALUES (?, ?, ?, ?, ?, ?)',
      [room, day, slot, week, reason, req.user.id]
    );
    res.status(201).json({ message: 'Room booked.' });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'That room is already booked for this slot.' });
    }
    console.error(err);
    res.status(500).json({ error: 'Server error.' });
  }
});


app.get('/api/bookings', async (req, res) => {
    const { day, week } = req.query;
  if (!day || !week) {
    return res.status(400).json({ error: 'Choose a day and week.' });
  }
    try {
    const [rows] = await db.query(
      'SELECT id, room, slot, booked_by FROM bookings WHERE day = ? AND week = ?',
      [day, week]
    );
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error.' });
  }

});
app.delete('/api/bookings/:id', requireAuth, requireLecturer, async (req, res) => {
  const id = req.params.id;
    try {
    const [result] = await db.query(
      'DELETE FROM bookings WHERE id = ? AND booked_by = ?',
      [id, req.user.id]
    );
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Booking not found, or it is not yours.' });
    }
    res.json({ message: 'Booking cancelled.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error.' });
  }
});
function requirePoster(req, res, next) {
  if (req.user.role !== 'admin' && req.user.role !== 'org') {
    return res.status(403).json({ error: 'Only administrators and student organizations can post announcements.' });
  }
  next();
}

app.get('/api/announcements', async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT a.id, a.title, a.body, a.created_at, u.name AS posted_by, u.role AS poster_role
       FROM announcements a
       JOIN users u ON u.id = a.posted_by
       ORDER BY a.created_at DESC`
    );
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error.' });
  }
});

app.post('/api/announcements', requireAuth, requirePoster, async (req, res) => {
  const { title, body } = req.body;
  if (!title || !body) {
    return res.status(400).json({ error: 'Enter a title and a message.' });
  }
  try {
    await db.query(
      'INSERT INTO announcements (title, body, posted_by) VALUES (?, ?, ?)',
      [title.trim(), body.trim(), req.user.id]
    );
    res.status(201).json({ message: 'Announcement posted.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error.' });
  }
});
app.get('/api/messages', requireAuth, async (req, res) => {
  const unit = (req.query.unit || '').trim().toUpperCase();
  const columns = `m.id, m.unit_code, m.body, m.parent_id, m.created_at,
                   u.name AS sender, u.role AS sender_role`;
  try {
    const [questions] = unit
      ? await db.query(
          `SELECT ${columns} FROM messages m JOIN users u ON u.id = m.sender_id
           WHERE m.parent_id IS NULL AND m.unit_code = ?
           ORDER BY m.created_at DESC LIMIT 50`, [unit])
      : await db.query(
          `SELECT ${columns} FROM messages m JOIN users u ON u.id = m.sender_id
           WHERE m.parent_id IS NULL
           ORDER BY m.created_at DESC LIMIT 50`);

    let replies = [];
    if (questions.length > 0) {
      [replies] = await db.query(
        `SELECT ${columns} FROM messages m JOIN users u ON u.id = m.sender_id
         WHERE m.parent_id IN (?) ORDER BY m.created_at ASC`,
        [questions.map(q => q.id)]
      );
    }
    res.json([...questions, ...replies]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error.' });
  }
});

app.post('/api/messages', requireAuth, async (req, res) => {
  const body = (req.body.body || '').trim();
  const parentId = req.body.parent_id || null;
  let unit = (req.body.unit_code || '').trim().toUpperCase().slice(0, 30) || 'GENERAL';

  if (!body) {
    return res.status(400).json({ error: 'Enter a message.' });
  }
  if (body.length > 1000) {
    return res.status(400).json({ error: 'Keep messages under 1000 characters.' });
  }

  try {
    if (parentId) {
      const [parents] = await db.query(
        'SELECT unit_code FROM messages WHERE id = ? AND parent_id IS NULL',
        [parentId]
      );
      if (parents.length === 0) {
        return res.status(400).json({ error: 'That question was not found.' });
      }
      unit = parents[0].unit_code;
    }
    await db.query(
      'INSERT INTO messages (unit_code, body, sender_id, parent_id) VALUES (?, ?, ?, ?)',
      [unit, body, req.user.id, parentId]
    );
    res.status(201).json({ message: 'Posted.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error.' });
  }
});
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`CampusConnect running on port ${PORT}`);
});