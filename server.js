const express = require('express');
const fs = require('fs');
const path = require('path');
const https = require('https');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, 'data.json');
const BOT_TOKEN = process.env.BOT_TOKEN;
const ADMIN_CHAT_ID = process.env.ADMIN_CHAT_ID;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

function loadData() {
  if (!fs.existsSync(DATA_FILE)) {
    const initial = {
      tables: [
        { id: 1, name: 'VIP 1', capacity: 4, status: 'free' },
        { id: 2, name: 'VIP 2', capacity: 4, status: 'free' },
        { id: 3, name: 'Лаунж 1', capacity: 6, status: 'free' },
        { id: 4, name: 'Лаунж 2', capacity: 6, status: 'free' },
        { id: 5, name: 'Барная стойка', capacity: 2, status: 'free' }
      ],
      reservations: []
    };
    fs.writeFileSync(DATA_FILE, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }
  const raw = fs.readFileSync(DATA_FILE, 'utf8') || '{}';
  try {
    const parsed = JSON.parse(raw);
    if (!parsed.tables) parsed.tables = [];
    if (!parsed.reservations) parsed.reservations = [];
    return parsed;
  } catch (e) {
    return { tables: [], reservations: [] };
  }
}

function saveData(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf8');
}

function isOverlap(startA, endA, startB, endB) {
  return startA < endB && startB < endA;
}

function sendTelegramMessage(text) {
  if (!BOT_TOKEN || !ADMIN_CHAT_ID) {
    return;
  }

  const payload = JSON.stringify({
    chat_id: ADMIN_CHAT_ID,
    text,
    parse_mode: 'HTML'
  });

  const options = {
    hostname: 'api.telegram.org',
    path: `/bot${BOT_TOKEN}/sendMessage`,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(payload)
    }
  };

  const req = https.request(options, (res) => {
    res.on('data', () => {});
  });

  req.on('error', (err) => {
    console.error('Telegram sendMessage error:', err.message);
  });

  req.write(payload);
  req.end();
}

app.get('/api/tables', (req, res) => {
  const data = loadData();
  res.json(data.tables);
});

app.get('/api/reservations', (req, res) => {
  const data = loadData();
  const { date } = req.query;
  if (date) {
    const dayStart = new Date(`${date}T00:00:00`);
    const dayEnd = new Date(`${date}T23:59:59`);
    const filtered = data.reservations.filter(r => {
      const start = new Date(r.start);
      return start >= dayStart && start <= dayEnd;
    });
    return res.json(filtered);
  }
  res.json(data.reservations);
});

app.post('/api/reservations', (req, res) => {
  const { name, phone, people, tableId, date, time, durationMinutes, comment, telegramUserId, telegramUsername, telegramName } = req.body;

  if (!name || !phone || !people || !tableId || !date || !time || !durationMinutes) {
    return res.status(400).json({ message: 'Заполните все обязательные поля.' });
  }

  const data = loadData();
  const table = data.tables.find(t => t.id === Number(tableId));
  if (!table) {
    return res.status(404).json({ message: 'Столик не найден.' });
  }

  if (people > table.capacity) {
    return res.status(400).json({ message: `Максимальная вместимость столика: ${table.capacity} человек.` });
  }

  const start = new Date(`${date}T${time}:00`);
  const end = new Date(start.getTime() + Number(durationMinutes) * 60000);

  const conflicts = data.reservations.filter(r => r.tableId === table.id)
    .some(r => {
      const existingStart = new Date(r.start);
      const existingEnd = new Date(r.end);
      return isOverlap(start, end, existingStart, existingEnd);
    });

  if (conflicts) {
    return res.status(409).json({ message: 'На это время столик уже забронирован. Выберите другой слот или столик.' });
  }

  const newReservation = {
    id: Date.now(),
    name,
    phone,
    people: Number(people),
    tableId: table.id,
    start: start.toISOString(),
    end: end.toISOString(),
    comment: comment || '',
    telegramUserId: telegramUserId || null,
    telegramUsername: telegramUsername || '',
    telegramName: telegramName || ''
  };

  data.reservations.push(newReservation);
  saveData(data);

  try {
    const dateLabel = `${date} ${time}`;
    const tableLabel = `${table.name} (${table.capacity} чел.)`;
    const tgInfo = telegramUserId
      ? `Telegram: ${telegramName || ''} ${telegramUsername ? `(@${telegramUsername})` : ''} [id: ${telegramUserId}]`
      : 'Telegram: не указано';

    const textLines = [
      'Новая бронь столика',
      '',
      `Столик: ${tableLabel}`,
      `Дата/время: ${dateLabel}`,
      `Гостей: ${people}`,
      `Имя: ${name}`,
      `Телефон: ${phone}`,
      `Комментарий: ${comment || '—'}`,
      tgInfo
    ];

    sendTelegramMessage(textLines.join('\n'));
  } catch (e) {
    console.error('Failed to send Telegram notification:', e.message);
  }

  res.status(201).json(newReservation);
});

app.patch('/api/tables/:id/status', (req, res) => {
  const tableId = Number(req.params.id);
  const { status } = req.body;
  const allowed = ['free', 'reserved', 'occupied'];

  if (!allowed.includes(status)) {
    return res.status(400).json({ message: 'Недопустимый статус.' });
  }

  const data = loadData();
  const table = data.tables.find(t => t.id === tableId);
  if (!table) {
    return res.status(404).json({ message: 'Столик не найден.' });
  }

  table.status = status;
  saveData(data);

  res.json(table);
});

app.delete('/api/reservations/:id', (req, res) => {
  const id = Number(req.params.id);
  const data = loadData();
  const index = data.reservations.findIndex(r => r.id === id);
  if (index === -1) {
    return res.status(404).json({ message: 'Бронь не найдена.' });
  }
  const [removed] = data.reservations.splice(index, 1);
  saveData(data);
  res.json(removed);
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});

