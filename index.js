const fs = require("fs");
const path = require("path");
const http = require("http");

const express = require("express");
const multer = require("multer");
const swaggerUi = require("swagger-ui-express");
const superagent = require("superagent");

require("dotenv").config();
const { Pool } = require("pg");

console.log("Superagent version:", superagent.VERSION || "installed");

// ---------------------------------------------------------------------
// 1. Налаштування з .env
// ---------------------------------------------------------------------
const HOST = process.env.HOST || "0.0.0.0";
const PORT = Number(process.env.PORT) || 3001;
const CACHE_DIR = process.env.CACHE_DIR || "./cache";

// створюємо теку для фото, якщо нема
if (!fs.existsSync(CACHE_DIR)) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  console.log("Створено теку кешу:", CACHE_DIR);
}

// ---------------------------------------------------------------------
// 2. Підключення до PostgreSQL через пул
// ---------------------------------------------------------------------
const pool = new Pool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
});

pool
  .connect()
  .then(() => console.log("Connected to PostgreSQL"))
  .catch((err) => console.error("PostgreSQL connection error:", err));

// ---------------------------------------------------------------------
// 3. Створення Express-додатку
// ---------------------------------------------------------------------
const app = express();

// Парсинг JSON і form-urlencoded (для форм)
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Віддаємо статичні файли (RegisterForm.html, SearchForm.html)
app.use(express.static(__dirname));

// ---------------------------------------------------------------------
// 4. Multer – завантаження фотографій у CACHE_DIR
// ---------------------------------------------------------------------
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, CACHE_DIR),
  filename: (req, file, cb) => cb(null, Date.now() + "-" + file.originalname),
});

const upload = multer({ storage });

// ---------------------------------------------------------------------
// 5. Swagger-опис API (усі операції з методички)
// ---------------------------------------------------------------------
const swaggerDocument = {
  openapi: "3.0.0",
  info: {
    title: "API інвентаризації",
    version: "1.0.0",
    description: "Swagger документація для Лабораторної роботи №7",
  },
  servers: [
    {
      url: `http://${HOST}:${PORT}`,
      description: "Локальний сервер",
    },
  ],
  paths: {
    "/register": {
      post: {
        summary: "Реєстрація інвентарного об'єкта",
        requestBody: {
          required: true,
          content: {
            "multipart/form-data": {
              schema: {
                type: "object",
                properties: {
                  inventory_name: { type: "string" },
                  description: { type: "string" },
                  photo: { type: "string", format: "binary" },
                },
                required: ["inventory_name"],
              },
            },
          },
        },
        responses: {
          201: { description: "Об'єкт успішно зареєстровано" },
          400: { description: "Не вистачає поля inventory_name" },
        },
      },
    },

    "/inventory": {
      get: {
        summary: "Отримати всі об'єкти",
        responses: {
          200: { description: "Список об'єктів" },
        },
      },
    },

    "/inventory/{id}": {
      get: {
        summary: "Отримати об'єкт за ID",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "integer" },
          },
        ],
        responses: {
          200: { description: "Об'єкт знайдено" },
          404: { description: "Об'єкт не знайдено" },
        },
      },
      put: {
        summary: "Оновити дані об'єкта",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "integer" },
          },
        ],
        requestBody: {
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  inventory_name: { type: "string" },
                  description: { type: "string" },
                },
              },
            },
          },
        },
        responses: {
          200: { description: "Об'єкт оновлено" },
          404: { description: "Об'єкт не знайдено" },
        },
      },
      delete: {
        summary: "Видалити об'єкт",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "integer" },
          },
        ],
        responses: {
          200: { description: "Об'єкт видалено" },
          404: { description: "Об'єкт не знайдено" },
        },
      },
    },

    "/inventory/{id}/photo": {
      get: {
        summary: "Отримати фото об'єкта",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "integer" },
          },
        ],
        responses: {
          200: { description: "Фото повернуто" },
          404: { description: "Фото або об'єкт не знайдено" },
        },
      },
      put: {
        summary: "Оновити фото об'єкта",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "integer" },
          },
        ],
        requestBody: {
          required: true,
          content: {
            "multipart/form-data": {
              schema: {
                type: "object",
                properties: {
                  photo: { type: "string", format: "binary" },
                },
                required: ["photo"],
              },
            },
          },
        },
        responses: {
          200: { description: "Фото оновлено" },
          404: { description: "Об'єкт не знайдено" },
        },
      },
    },

    "/search": {
      post: {
        summary: "Пошук об'єкта",
        requestBody: {
          content: {
            "application/x-www-form-urlencoded": {
              schema: {
                type: "object",
                properties: {
                  id: { type: "integer" },
                  has_photo: { type: "boolean" },
                },
                required: ["id"],
              },
            },
          },
        },
        responses: {
          200: { description: "Об'єкт знайдено" },
          404: { description: "Об'єкт не знайдено" },
        },
      },
    },
  },
};

app.use("/docs", swaggerUi.serve, swaggerUi.setup(swaggerDocument));

// ---------------------------------------------------------------------
// 6. Маршрути – ВСЕ ЧЕРЕЗ БАЗУ ДАНИХ
// ---------------------------------------------------------------------

// helper: перетворити рядок has_photo в булевий
function parseHasPhoto(value) {
  if (typeof value === "boolean") return value;
  if (typeof value !== "string") return false;
  return ["1", "true", "on", "yes"].includes(value.toLowerCase());
}

// POST /register – створити новий запис
app.post("/register", upload.single("photo"), async (req, res) => {
  const { inventory_name, description } = req.body;

  if (!inventory_name) {
    return res
      .status(400)
      .json({ error: "Поле inventory_name є обов'язковим" });
  }

  const photoFilename = req.file ? req.file.filename : null;

  try {
    const result = await pool.query(
      "INSERT INTO inventory (name, description, photo_path) VALUES ($1, $2, $3) RETURNING id, name, description, photo_path",
      [inventory_name, description || "", photoFilename]
    );
    const row = result.rows[0];

    const item = {
      id: row.id,
      inventory_name: row.name,
      description: row.description,
      photoFilename: row.photo_path,
      photo: row.photo_path ? `/inventory/${row.id}/photo` : null,
    };

    return res.status(201).json(item);
  } catch (err) {
    console.error("Insert DB error:", err);
    return res.status(500).json({ error: "Помилка бази даних" });
  }
});

// GET /inventory – усі об'єкти
app.get("/inventory", async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT id, name, description, photo_path FROM inventory ORDER BY id ASC"
    );
    return res.status(200).json(result.rows);
  } catch (err) {
    console.error("Select all DB error:", err);
    return res.status(500).json({ error: "Помилка бази даних" });
  }
});

// GET /inventory/:id – об'єкт за ID
app.get("/inventory/:id", async (req, res) => {
  const id = parseInt(req.params.id, 10);

  try {
    const result = await pool.query(
      "SELECT id, name, description, photo_path FROM inventory WHERE id = $1",
      [id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Об'єкт не знайдено" });
    }
    return res.status(200).json(result.rows[0]);
  } catch (err) {
    console.error("Select by id DB error:", err);
    return res.status(500).json({ error: "Помилка бази даних" });
  }
});

// PUT /inventory/:id – оновити ім'я/опис
app.put("/inventory/:id", async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const { inventory_name, description } = req.body;

  try {
    // перевіряємо, що об'єкт є
    const existing = await pool.query(
      "SELECT id FROM inventory WHERE id = $1",
      [id]
    );
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: "Об'єкт не знайдено" });
    }

    await pool.query(
      "UPDATE inventory SET name = COALESCE($1, name), description = COALESCE($2, description) WHERE id = $3",
      [inventory_name ?? null, description ?? null, id]
    );

    const updated = await pool.query(
      "SELECT id, name, description, photo_path FROM inventory WHERE id = $1",
      [id]
    );

    return res.status(200).json(updated.rows[0]);
  } catch (err) {
    console.error("Update DB error:", err);
    return res.status(500).json({ error: "Помилка бази даних" });
  }
});

// GET /inventory/:id/photo – віддати фото з файлової системи
app.get("/inventory/:id/photo", async (req, res) => {
  const id = parseInt(req.params.id, 10);

  try {
    const result = await pool.query(
      "SELECT photo_path FROM inventory WHERE id = $1",
      [id]
    );
    if (result.rows.length === 0 || !result.rows[0].photo_path) {
      return res.status(404).json({ error: "Фото не знайдено" });
    }

    const filePath = path.resolve(CACHE_DIR, result.rows[0].photo_path);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: "Фото не знайдено" });
    }

    return res.sendFile(filePath);
  } catch (err) {
    console.error("Get photo error:", err);
    return res.status(500).json({ error: "Помилка бази даних" });
  }
});

// PUT /inventory/:id/photo – оновити фото
app.put("/inventory/:id/photo", upload.single("photo"), async (req, res) => {
  const id = parseInt(req.params.id, 10);

  if (!req.file) {
    return res.status(400).json({ error: "Не передано файл photo" });
  }

  try {
    const existing = await pool.query(
      "SELECT photo_path FROM inventory WHERE id = $1",
      [id]
    );
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: "Об'єкт не знайдено" });
    }

    // видаляємо старе фото, якщо було
    const oldPhoto = existing.rows[0].photo_path;
    if (oldPhoto) {
      const oldPath = path.resolve(CACHE_DIR, oldPhoto);
      if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
    }

    // зберігаємо нове ім'я у БД
    await pool.query("UPDATE inventory SET photo_path = $1 WHERE id = $2", [
      req.file.filename,
      id,
    ]);

    return res.status(200).json({
      id,
      photoFilename: req.file.filename,
      photo: `/inventory/${id}/photo`,
    });
  } catch (err) {
    console.error("Update photo DB error:", err);
    return res.status(500).json({ error: "Помилка бази даних" });
  }
});

// DELETE /inventory/:id – видалити об'єкт + фото
app.delete("/inventory/:id", async (req, res) => {
  const id = parseInt(req.params.id, 10);

  try {
    const existing = await pool.query(
      "SELECT photo_path FROM inventory WHERE id = $1",
      [id]
    );
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: "Об'єкт не знайдено" });
    }

    const photo = existing.rows[0].photo_path;
    if (photo) {
      const photoPath = path.resolve(CACHE_DIR, photo);
      if (fs.existsSync(photoPath)) fs.unlinkSync(photoPath);
    }

    await pool.query("DELETE FROM inventory WHERE id = $1", [id]);

    return res.status(200).json({ message: "Об'єкт видалено" });
  } catch (err) {
    console.error("Delete DB error:", err);
    return res.status(500).json({ error: "Помилка бази даних" });
  }
});

// POST /search – пошук + опціональне додавання URL фото в опис
app.post("/search", async (req, res) => {
  const id = parseInt(req.body.id, 10);
  const hasPhoto = parseHasPhoto(req.body.has_photo);

  if (Number.isNaN(id)) {
    return res.status(400).json({ error: "Некоректний id" });
  }

  try {
    const result = await pool.query(
      "SELECT id, name, description, photo_path FROM inventory WHERE id = $1",
      [id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Об'єкт не знайдено" });
    }

    const row = result.rows[0];
    let description = row.description || "";
    const photoPath = row.photo_path
      ? `/inventory/${row.id}/photo`
      : null;

    if (hasPhoto && photoPath) {
      const photoUrl = `${req.protocol}://${req.get("host")}${photoPath}`;
      description += (description ? " " : "") + `Фото: ${photoUrl}`;
    }

    const response = {
      id: row.id,
      inventory_name: row.name,
      description,
      photoFilename: row.photo_path,
      photo: photoPath,
    };

    return res.status(200).json(response);
  } catch (err) {
    console.error("Search DB error:", err);
    return res.status(500).json({ error: "Помилка бази даних" });
  }
});

// 404 для всіх інших маршрутів
app.use((req, res) => res.status(404).send("Not found"));

// ---------------------------------------------------------------------
// 7. Запуск HTTP-сервера
// ---------------------------------------------------------------------
http.createServer(app).listen(PORT, HOST, () => {
  console.log(`Server running at http://${HOST}:${PORT}`);
  console.log(`Swagger docs: http://${HOST}:${PORT}/docs`);
});
