// ----------------------
// ТВОЇ ІМПОРТИ (ЗБЕРЕЖЕНО)
// ----------------------
const fs = require('fs');
const path = require('path');
const http = require('http');

const express = require('express');
const multer = require('multer');
const { Command } = require('commander');
const swaggerUi = require('swagger-ui-express');
const superagent = require('superagent');

// ----------------------
// ДОДАНО ДЛЯ ЛР7
// ----------------------
require('dotenv').config();     // <── Підключає .env
const { Pool } = require("pg"); // <── PostgreSQL

console.log('Superagent version:', superagent.VERSION || 'installed');

// ----------------------
// COMMANDER (твій, не чіпаю)
// ----------------------
const program = new Command();

program
  .requiredOption('-h, --host <host>', 'Server host (обов\'язковий параметр)')
  .requiredOption('-p, --port <port>', 'Server port (обов\'язковий параметр)', (value) => parseInt(value, 10))
  .requiredOption('-c, --cache <dir>', 'Cache directory (обов\'язковий параметр)');

program.parse(process.argv);
const options = program.opts();

const HOST = options.host;
const PORT = options.port;
const CACHE_DIR = path.resolve(options.cache);

if (!fs.existsSync(CACHE_DIR)) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  console.log('Створено теку кешу:', CACHE_DIR);
}

// ----------------------
// ТВОЇ ЗМІННІ (не ламаю)
// ----------------------
let nextId = 1;
const inventory = [];

function findItemById(id) {
  return inventory.find((item) => item.id === id);
}

// ----------------------
// PostgreSQL підʼєднання (ЛР7)
// ----------------------
const pool = new Pool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME
});

// тестуємо зʼєднання
pool.connect()
  .then(() => console.log("Connected to PostgreSQL"))
  .catch(err => console.error("PostgreSQL connection error:", err));


// ----------------------
// EXPRESS (твій, не міняю)
// ----------------------
const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(__dirname));


// ----------------------
// MULTER (твій, не міняю)
// ----------------------
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, CACHE_DIR);
  },
  filename: (req, file, cb) => {
    const uniqueName = Date.now() + '-' + file.originalname;
    cb(null, uniqueName);
  }
});

const upload = multer({ storage });


// ----------------------
// Swagger (твій, не чіпав)
// ----------------------
const swaggerDocument = {
  openapi: '3.0.0',
  info: {
    title: 'Inventory Service API',
    version: '1.0.0',
    description: 'Простий сервіс інвентаризації для лабораторної роботи №6 та №7'
  },
  servers: [
    {
      url: `http://${HOST}:${PORT}`,
      description: 'Локальний сервер'
    }
  ],
};

app.use('/docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));


// =================================================================
//                          !!! ЛР7 ДОПОВНЕННЯ !!!
// =================================================================
// Кожен раз, коли твій сервіс щось записує → тепер дані зберігаються
// і у твоєму JS-масиві (як було), і в PostgreSQL (вимога ЛР7).


// ----------------------
// POST /register  (додано запис у БД)
// ----------------------
app.post('/register', upload.single('photo'), async (req, res) => {
  const { inventory_name, description } = req.body;

  if (!inventory_name) {
    return res.status(400).json({ error: 'Поле inventory_name є обов\'язковим' });
  }

  const id = nextId++;

  const photoFilename = req.file ? req.file.filename : null;

  const item = {
    id,
    inventory_name,
    description: description || '',
    photoFilename,
    photo: photoFilename ? `/inventory/${id}/photo` : null
  };

  // ❗ ТВОЯ СТАРА ЛОГІКА — ЗБЕРІГАЄМО
  inventory.push(item);

  // ❗ ЛР7: тепер зберігаємо і в БД
  try {
    await pool.query(
      "INSERT INTO inventory (id, name, description, photo_path) VALUES ($1, $2, $3, $4)",
      [id, inventory_name, description, photoFilename]
    );
  } catch (err) {
    console.error("DB insert error:", err);
  }

  return res.status(201).json(item);
});


// ----------------------
// GET /inventory — ТЕПЕР ЧИТАЄ З БД
// ----------------------
app.get('/inventory', async (req, res) => {
  try {
    const result = await pool.query("SELECT * FROM inventory ORDER BY id ASC");
    return res.status(200).json(result.rows);
  } catch (err) {
    console.error("DB read error:", err);
    return res.status(500).json({ error: "Database error" });
  }
});


// ----------------------
// GET /inventory/:id — БД + fallback до твого масиву
// ----------------------
app.get('/inventory/:id', async (req, res) => {
  const id = parseInt(req.params.id, 10);

  try {
    const result = await pool.query("SELECT * FROM inventory WHERE id=$1", [id]);

    if (result.rows.length > 0) {
      return res.status(200).json(result.rows[0]);
    }
  } catch {
    console.error("DB error");
  }

  // fallback
  const item = findItemById(id);
  if (!item) return res.status(404).json({ error: 'Річ не знайдена' });

  return res.status(200).json(item);
});


// ----------------------
// PUT /inventory/:id — оновлюємо і БД, і масив
// ----------------------
app.put('/inventory/:id', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const item = findItemById(id);

  if (!item) {
    return res.status(404).json({ error: 'Річ не знайдена' });
  }

  const { inventory_name, description } = req.body;

  if (inventory_name !== undefined) item.inventory_name = inventory_name;
  if (description !== undefined) item.description = description;

  try {
    await pool.query(
      "UPDATE inventory SET name=$1, description=$2 WHERE id=$3",
      [inventory_name, description, id]
    );
  } catch (err) {
    console.error("DB update error:", err);
  }

  return res.status(200).json(item);
});


// ----------------------
// GET /inventory/:id/photo  (твій — не змінюю)
// ----------------------
app.get('/inventory/:id/photo', (req, res) => {
  const id = parseInt(req.params.id, 10);
  const item = findItemById(id);

  if (!item || !item.photoFilename) {
    return res.status(404).json({ error: 'Фото не знайдено' });
  }

  const filePath = path.join(CACHE_DIR, item.photoFilename);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Фото не знайдено' });
  }

  res.setHeader('Content-Type', 'image/jpeg');
  return res.sendFile(filePath);
});


// ----------------------
// PUT /inventory/:id/photo — також можна додати update у БД
// ----------------------
app.put('/inventory/:id/photo', upload.single('photo'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const item = findItemById(id);

  if (!item) return res.status(404).json({ error: 'Річ не знайдена' });
  if (!req.file) return res.status(400).json({ error: 'Не передано файл photo' });

  if (item.photoFilename) {
    const oldPath = path.join(CACHE_DIR, item.photoFilename);
    if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
  }

  item.photoFilename = req.file.filename;
  item.photo = `/inventory/${id}/photo`;

  try {
    await pool.query(
      "UPDATE inventory SET photo_path=$1 WHERE id=$2",
      [req.file.filename, id]
    );
  } catch {
    console.error("DB photo update error");
  }

  return res.status(200).json(item);
});


// ----------------------
// DELETE /inventory/:id — видаляємо з БД + масиву
// ----------------------
app.delete('/inventory/:id', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const index = inventory.findIndex((item) => item.id === id);

  if (index === -1) {
    return res.status(404).json({ error: 'Річ не знайдена' });
  }

  const [deleted] = inventory.splice(index, 1);

  if (deleted.photoFilename) {
    const photoPath = path.join(CACHE_DIR, deleted.photoFilename);
    if (fs.existsSync(photoPath)) fs.unlinkSync(photoPath);
  }

  try {
    await pool.query("DELETE FROM inventory WHERE id=$1", [id]);
  } catch (err) {
    console.error("DB delete error:", err);
  }

  return res.status(200).json({ message: 'Річ видалено' });
});


// ----------------------
// POST /search (твій, не ламав)
// ----------------------
app.post('/search', (req, res) => {
  const id = parseInt(req.body.id, 10);
  const hasPhoto = !!req.body.has_photo;

  const item = findItemById(id);
  if (!item) {
    return res.status(404).json({ error: 'Річ не знайдена' });
  }

  const result = { ...item };

  if (hasPhoto && item.photo) {
    const photoUrl = `${req.protocol}://${req.get('host')}${item.photo}`;
    result.description = (result.description || '') + ` Фото: ${photoUrl}`;
  }

  return res.status(201).json(result);
});


// ----------------------
// ОБРОБКА ПОМИЛОК (твій)
// ----------------------
app.use((req, res) => {
  res.status(404).send('Not found');
});


// ----------------------
// СТАРТ СЕРВЕРА (твій, не змінюю)
// ----------------------
const server = http.createServer(app);

server.listen(PORT, HOST, () => {
  console.log(`Server is running at http://${HOST}:${PORT}`);
  console.log('Cache directory:', CACHE_DIR);
  console.log('Swagger docs:', `http://${HOST}:${PORT}/docs`);
});