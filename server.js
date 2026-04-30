const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cors = require('cors');
const path = require('path');

const app = express();
const PORT = 3000;
const JWT_SECRET = 'taskmanager_secret_key_2024';

// ── Database Setup ─────────────────────────────────────────────────────────────
const dbPath = path.join(__dirname, 'tasks.db');
const db = new sqlite3.Database(dbPath, (err) => {
  if (err) {
    console.error('Error connecting to database:', err.message);
  } else {
    console.log('Connected to the SQLite database.');
    initializeDatabase();
  }
});

// Helper for promisified queries
const run = (sql, params = []) => {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
      if (err) reject(err);
      else resolve(this);
    });
  });
};

const get = (sql, params = []) => {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) reject(err);
      else resolve(row);
    });
  });
};

const all = (sql, params = []) => {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
};

async function initializeDatabase() {
  await run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      description TEXT,
      priority TEXT NOT NULL CHECK(priority IN ('P1', 'P2', 'P3')),
      due_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'in_progress', 'completed')),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id)
    )
  `);

  // Seed default user
  const existing = await get('SELECT id FROM users WHERE username = ?', ['elirigobeli']);
  if (!existing) {
    const hash = bcrypt.hashSync('geracaoai', 10);
    await run('INSERT INTO users (username, password) VALUES (?, ?)', ['elirigobeli', hash]);
    console.log('✅ Default user created: elirigobeli / geracaoai');
  }
}

// ── Middleware ─────────────────────────────────────────────────────────────────
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const authenticate = (req, res, next) => {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  try {
    const payload = jwt.verify(auth.split(' ')[1], JWT_SECRET);
    req.userId = payload.userId;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid token' });
  }
};

// ── Auth Routes ────────────────────────────────────────────────────────────────
app.post('/api/login', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password required' });
  }

  try {
    const user = await get('SELECT * FROM users WHERE username = ?', [username]);
    if (!user || !bcrypt.compareSync(password, user.password)) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const token = jwt.sign({ userId: user.id, username: user.username }, JWT_SECRET, { expiresIn: '24h' });
    res.json({ token, username: user.username });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Task Routes ────────────────────────────────────────────────────────────────
// GET all tasks
app.get('/api/tasks', authenticate, async (req, res) => {
  const { status, priority, search, sort } = req.query;
  let query = 'SELECT * FROM tasks WHERE user_id = ?';
  const params = [req.userId];

  if (status) { query += ' AND status = ?'; params.push(status); }
  if (priority) { query += ' AND priority = ?'; params.push(priority); }
  if (search) { query += ' AND (name LIKE ? OR description LIKE ?)'; params.push(`%${search}%`, `%${search}%`); }

  const orderMap = {
    'due_date': 'due_date ASC',
    'priority': "CASE priority WHEN 'P1' THEN 1 WHEN 'P2' THEN 2 WHEN 'P3' THEN 3 END",
    'created': 'created_at DESC',
    'name': 'name ASC'
  };
  query += ` ORDER BY ${orderMap[sort] || 'created_at DESC'}`;

  try {
    const tasks = await all(query, params);
    res.json(tasks);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET single task
app.get('/api/tasks/:id', authenticate, async (req, res) => {
  try {
    const task = await get('SELECT * FROM tasks WHERE id = ? AND user_id = ?', [req.params.id, req.userId]);
    if (!task) return res.status(404).json({ error: 'Task not found' });
    res.json(task);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST create task
app.post('/api/tasks', authenticate, async (req, res) => {
  const { name, description, priority, due_date, status } = req.body;
  if (!name || !priority || !due_date) {
    return res.status(400).json({ error: 'Name, priority and due_date are required' });
  }
  if (!['P1', 'P2', 'P3'].includes(priority)) {
    return res.status(400).json({ error: 'Priority must be P1, P2 or P3' });
  }

  try {
    const result = await run(
      'INSERT INTO tasks (user_id, name, description, priority, due_date, status) VALUES (?, ?, ?, ?, ?, ?)',
      [req.userId, name, description || '', priority, due_date, status || 'pending']
    );

    const task = await get('SELECT * FROM tasks WHERE id = ?', [result.lastID]);
    res.status(201).json(task);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT update task
app.put('/api/tasks/:id', authenticate, async (req, res) => {
  try {
    const existing = await get('SELECT * FROM tasks WHERE id = ? AND user_id = ?', [req.params.id, req.userId]);
    if (!existing) return res.status(404).json({ error: 'Task not found' });

    const { name, description, priority, due_date, status } = req.body;

    await run(`
      UPDATE tasks SET
        name = COALESCE(?, name),
        description = COALESCE(?, description),
        priority = COALESCE(?, priority),
        due_date = COALESCE(?, due_date),
        status = COALESCE(?, status),
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND user_id = ?
    `, [name, description, priority, due_date, status, req.params.id, req.userId]);

    const task = await get('SELECT * FROM tasks WHERE id = ?', [req.params.id]);
    res.json(task);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE task
app.delete('/api/tasks/:id', authenticate, async (req, res) => {
  try {
    const existing = await get('SELECT * FROM tasks WHERE id = ? AND user_id = ?', [req.params.id, req.userId]);
    if (!existing) return res.status(404).json({ error: 'Task not found' });

    await run('DELETE FROM tasks WHERE id = ? AND user_id = ?', [req.params.id, req.userId]);
    res.json({ message: 'Task deleted successfully' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET stats
app.get('/api/stats', authenticate, async (req, res) => {
  try {
    const total = (await get('SELECT COUNT(*) as count FROM tasks WHERE user_id = ?', [req.userId])).count;
    const pending = (await get("SELECT COUNT(*) as count FROM tasks WHERE user_id = ? AND status = 'pending'", [req.userId])).count;
    const in_progress = (await get("SELECT COUNT(*) as count FROM tasks WHERE user_id = ? AND status = 'in_progress'", [req.userId])).count;
    const completed = (await get("SELECT COUNT(*) as count FROM tasks WHERE user_id = ? AND status = 'completed'", [req.userId])).count;
    const overdue = (await get("SELECT COUNT(*) as count FROM tasks WHERE user_id = ? AND due_date < date('now') AND status != 'completed'", [req.userId])).count;
    const p1 = (await get("SELECT COUNT(*) as count FROM tasks WHERE user_id = ? AND priority = 'P1' AND status != 'completed'", [req.userId])).count;
    res.json({ total, pending, in_progress, completed, overdue, p1 });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Fallback
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`🚀 TaskFlow running at http://localhost:${PORT}`);
  console.log(`📝 Login: elirigobeli / geracaoai`);
});
