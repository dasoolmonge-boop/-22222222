let tgWebApp = null;
let tgUser = null;

async function fetchJSON(url, options) {
  const res = await fetch(url, options);
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const msg = data.message || 'Произошла ошибка. Попробуйте позже.';
    throw new Error(msg);
  }
  return res.json();
}

function formatTimeRange(startIso, endIso) {
  const start = new Date(startIso);
  const end = new Date(endIso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(start.getHours())}:${pad(start.getMinutes())}–${pad(end.getHours())}:${pad(end.getMinutes())}`;
}

function todayISODate() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

async function loadTables() {
  const select = document.getElementById('table-select');
  const statusContainer = document.getElementById('tables-status');
  try {
    const tables = await fetchJSON('/api/tables');
    select.innerHTML = '<option value="">Выберите столик</option>';
    tables.forEach((t) => {
      const opt = document.createElement('option');
      opt.value = t.id;
      opt.textContent = `${t.name} (${t.capacity} чел.)`;
      select.appendChild(opt);
    });

    const reservations = await fetchJSON(`/api/reservations?date=${todayISODate()}`);
    statusContainer.innerHTML = '';

    const now = new Date();

    tables.forEach((table) => {
      let currentReservation = null;
      let nextReservation = null;

      reservations
        .filter((r) => r.tableId === table.id)
        .forEach((r) => {
          const start = new Date(r.start);
          const end = new Date(r.end);
          if (start <= now && now <= end) {
            currentReservation = r;
          } else if (start > now) {
            if (!nextReservation || start < new Date(nextReservation.start)) {
              nextReservation = r;
            }
          }
        });

      let status = table.status || 'free';
      if (currentReservation) {
        status = 'occupied';
      } else if (nextReservation && status === 'free') {
        status = 'reserved';
      }

      const card = document.createElement('div');
      card.className = 'table-card';

      const header = document.createElement('div');
      header.className = 'table-card-header';

      const left = document.createElement('div');
      left.innerHTML = `<div class="table-name">${table.name}</div><div class="table-capacity">${table.capacity} чел.</div>`;

      const statusEl = document.createElement('span');
      statusEl.className = `table-status status-${status}`;
      statusEl.textContent =
        status === 'free' ? 'свободен' : status === 'reserved' ? 'забронирован' : 'занят';

      header.appendChild(left);
      header.appendChild(statusEl);
      card.appendChild(header);

      const next = document.createElement('div');
      next.className = 'table-next';
      if (currentReservation) {
        next.textContent = `Занят до ${formatTimeRange(currentReservation.start, currentReservation.end).split('–')[1]}`;
      } else if (nextReservation) {
        next.textContent = `Бронь: ${formatTimeRange(nextReservation.start, nextReservation.end)}`;
      } else {
        next.textContent = 'Свободен весь вечер';
      }
      card.appendChild(next);

      statusContainer.appendChild(card);
    });
  } catch (e) {
    if (select) {
      select.innerHTML = `<option value="">Ошибка загрузки столиков</option>`;
    }
    if (statusContainer) {
      statusContainer.innerHTML = '<span style="font-size:0.8rem;color:#ff9f9f;">Не удалось загрузить данные о столиках.</span>';
    }
    console.error(e);
  }
}

function scrollToBooking(tableId) {
  const select = document.getElementById('table-select');
  const bookingEl = document.getElementById('booking');

  if (select && tableId) {
    const value = String(tableId);
    const hasOption = Array.from(select.options).some((o) => String(o.value) === value);
    if (hasOption) {
      select.value = value;
    }
  }

  if (bookingEl) {
    bookingEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

function initHallMapInteractions() {
  const mapTables = document.querySelectorAll('.hall-table[data-table-id]');
  mapTables.forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.getAttribute('data-table-id');
      scrollToBooking(id);
    });
  });
}

function initBookingForm() {
  const form = document.getElementById('booking-form');
  const messageEl = document.getElementById('booking-message');
  const dateInput = form.querySelector('input[name="date"]');
  const nameInput = form.querySelector('input[name="name"]');

  if (dateInput) {
    dateInput.value = todayISODate();
    dateInput.min = todayISODate();
  }

  if (nameInput && tgUser && tgUser.first_name) {
    const fullName = `${tgUser.first_name || ''} ${tgUser.last_name || ''}`.trim();
    if (fullName) {
      nameInput.value = fullName;
    }
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    messageEl.textContent = '';
    messageEl.className = 'form-message';

    const formData = new FormData(form);
    const payload = Object.fromEntries(formData.entries());

    if (tgUser) {
      payload.telegramUserId = tgUser.id;
      payload.telegramUsername = tgUser.username || '';
      payload.telegramName = `${tgUser.first_name || ''} ${tgUser.last_name || ''}`.trim();
    }

    try {
      const res = await fetchJSON('/api/reservations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      messageEl.textContent = 'Бронь успешно создана. Ждём вас!';
      messageEl.classList.add('success');
      form.reset();
      if (dateInput) {
        dateInput.value = todayISODate();
      }
      await loadTables();
    } catch (err) {
      messageEl.textContent = err.message;
      messageEl.classList.add('error');
    }
  });
}

document.addEventListener('DOMContentLoaded', () => {
  const yearEl = document.getElementById('year');
  if (yearEl) {
    yearEl.textContent = new Date().getFullYear();
  }

   if (window.Telegram && window.Telegram.WebApp) {
    tgWebApp = window.Telegram.WebApp;
    tgWebApp.ready();
    tgWebApp.expand();
    tgUser = (tgWebApp.initDataUnsafe && tgWebApp.initDataUnsafe.user) || null;
  }

  loadTables();
  initBookingForm();
  initHallMapInteractions();
});

