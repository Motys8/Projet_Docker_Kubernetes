const express = require('express');
const path = require('path');
const { Pool } = require('pg');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const requiredEnv = [
  'DB_HOST',
  'DB_PORT',
  'DB_NAME',
  'DB_USER',
  'DB_PASSWORD',
  'APP_PORT',
];

const missingEnv = requiredEnv.filter((name) => !process.env[name]);
if (missingEnv.length > 0) {
  console.error(`Variables d’environnement manquantes : ${missingEnv.join(', ')}`);
  process.exit(1);
}

function readPort(name) {
  const port = Number(process.env[name]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error(`Port invalide : ${name}`);
    process.exit(1);
  }
  return port;
}

const pool = new Pool({
  host: process.env.DB_HOST,
  port: readPort('DB_PORT'),
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
});

const PORT = readPort('APP_PORT');

// APP-4 : Route healthz (sans interroger la base)
app.get('/healthz', (req, res) => {
  res.status(200).send('OK');
});

// Empêche le crash de Node.js si PostgreSQL coupe une connexion inactive (test T6)
pool.on('error', (err) => {
  console.error('Connexion inactive PostgreSQL perdue :', err.message);
});

// APP-5 : Route readyz (teste la connexion à la base)
app.get('/readyz', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.status(200).send('Ready');
  } catch (err) {
    res.status(503).send('Database not ready');
  }
});

// APP-1, APP-2 : Lister les tâches
app.get('/api/tasks', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM taches ORDER BY id DESC');
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// APP-1, APP-2 : Créer une tâche
app.post('/api/tasks', async (req, res) => {
  const { titre } = req.body;
  try {
    const result = await pool.query(
      'INSERT INTO taches (titre, terminee, date_creation) VALUES ($1, false, NOW()) RETURNING *',
      [titre]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// APP-2 : Marquer une tâche comme terminée / non terminée
app.patch('/api/tasks/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(
      'UPDATE taches SET terminee = NOT terminee WHERE id = $1 RETURNING *',
      [id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Tâche introuvable' });
    }
    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// APP-2 : Supprimer une tâche
app.delete('/api/tasks/:id', async (req, res) => {
  const { id } = req.params;
  try {
    await pool.query('DELETE FROM taches WHERE id = $1', [id]);
    res.status(204).send();
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// BONUS APP-6 : Route pour récupérer le nom du Pod
app.get('/api/hostname', (req, res) => {
  res.json({
    hostname: process.env.HOSTNAME || 'localhost-dev',
    version: process.env.APP_VERSION || require('./package.json').version,
  });
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});



