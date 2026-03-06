async function fetchJSON(url, options) {
  const res = await fetch(url, options);
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const msg = data.message || 'Ошибка запроса.';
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

async function loadAdminData() {
  const dateInput = document.getElementById('admin-date');
  const filterSelect = document.getElementById('admin-filter');
  const tablesContainer = document.getElementById('admin-tables');
  const reservationsContainer = document.getElementById('admin-reservations');

  const date = dateInput.value || todayISODate();
  if (!dateInput.value) dateInput.value = date;

  try {
    const [tables, reservations] = await Promise.all([
      fetchJSON('/api/tables'),
      fetchJSON(`/api/reservations?date=${date}`),
    ]);

    const now = new Date();

    tablesContainer.innerHTML = '';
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
      card.dataset.tableId = table.id;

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
        next.textContent = `След. бронь: ${formatTimeRange(nextReservation.start, nextReservation.end)}`;
      } else {
        next.textContent = 'Свободен';
      }
      card.appendChild(next);

      const controls = document.createElement('div');
      controls.style.marginTop = '6px';
      controls.style.display = 'flex';
      controls.style.flexWrap = 'wrap';
      controls.style.gap = '6px';

      ['free', 'reserved', 'occupied'].forEach((s) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn-secondary';
        btn.style.padding = '4px 8px';
        btn.style.fontSize = '0.7rem';
        btn.textContent =
          s === 'free' ? 'Свободен' : s === 'reserved' ? 'Бронь' : 'Занят';
        if (s === status) {
          btn.style.opacity = '0.7';
        }
        btn.addEventListener('click', async () => {
          try {
            await fetchJSON(`/api/tables/${table.id}/status`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ status: s }),
            });
            loadAdminData();
          } catch (e) {
            alert(e.message);
          }
        });
        controls.appendChild(btn);
      });

      card.appendChild(controls);

      tablesContainer.appendChild(card);
    });

    const filter = filterSelect.value;
    let filteredReservations = reservations;
    const nowTime = new Date();

    if (filter === 'current') {
      filteredReservations = reservations.filter((r) => {
        const start = new Date(r.start);
        const end = new Date(r.end);
        return start <= nowTime && nowTime <= end;
      });
    } else if (filter === 'future') {
      filteredReservations = reservations.filter((r) => new Date(r.start) >= nowTime);
    }

    if (!filteredReservations.length) {
      reservationsContainer.classList.add('empty-state');
      reservationsContainer.innerHTML = '<span>На выбранную дату броней нет.</span>';
    } else {
      reservationsContainer.classList.remove('empty-state');
      reservationsContainer.innerHTML = '';

      const byId = {};
      tables.forEach((t) => {
        byId[t.id] = t.name;
      });

      filteredReservations
        .sort((a, b) => new Date(a.start) - new Date(b.start))
        .forEach((r) => {
          const item = document.createElement('div');
          item.className = 'reservation-item';
          item.dataset.reservationId = r.id;

          const left = document.createElement('div');
          left.innerHTML = `
            <div class="reservation-time">${formatTimeRange(r.start, r.end)}</div>
            <div class="reservation-meta">${r.name} • ${r.phone}</div>
            <div class="reservation-table">${byId[r.tableId] || 'Столик ' + r.tableId} • ${r.people} чел.</div>
          `;

          const right = document.createElement('div');
          right.style.display = 'flex';
          right.style.alignItems = 'center';
          right.style.fontSize = '0.7rem';
          right.style.color = 'rgba(255,255,255,0.7)';
          right.textContent = 'Подробнее';

          item.appendChild(left);
          item.appendChild(right);

          item.addEventListener('click', () => openReservationModal(r, byId[r.tableId]));

          reservationsContainer.appendChild(item);
        });
    }
  } catch (e) {
    console.error(e);
    tablesContainer.innerHTML =
      '<span style="font-size:0.8rem;color:#ff9f9f;">Ошибка загрузки данных.</span>';
    reservationsContainer.innerHTML =
      '<span style="font-size:0.8rem;color:#ff9f9f;">Ошибка загрузки данных.</span>';
  }
}

function openReservationModal(reservation, tableName) {
  const modal = document.getElementById('reservation-modal');
  const details = document.getElementById('reservation-details');
  const deleteBtn = document.getElementById('delete-reservation');

  const date = new Date(reservation.start);
  const pad = (n) => String(n).padStart(2, '0');
  const dateStr = `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()}`;

  details.innerHTML = `
    <p><strong>Дата:</strong> ${dateStr}</p>
    <p><strong>Время:</strong> ${formatTimeRange(reservation.start, reservation.end)}</p>
    <p><strong>Столик:</strong> ${tableName || 'Столик ' + reservation.tableId}</p>
    <p><strong>Гость:</strong> ${reservation.name}</p>
    <p><strong>Телефон:</strong> ${reservation.phone}</p>
    <p><strong>Гостей:</strong> ${reservation.people}</p>
    ${
      reservation.comment
        ? `<p><strong>Комментарий:</strong> ${reservation.comment}</p>`
        : ''
    }
  `;

  deleteBtn.onclick = async () => {
    if (!confirm('Точно отменить бронь?')) return;
    try {
      await fetchJSON(`/api/reservations/${reservation.id}`, { method: 'DELETE' });
      closeModal();
      loadAdminData();
    } catch (e) {
      alert(e.message);
    }
  };

  modal.classList.add('active');
}

function closeModal() {
  const modal = document.getElementById('reservation-modal');
  modal.classList.remove('active');
}

document.addEventListener('DOMContentLoaded', () => {
  const dateInput = document.getElementById('admin-date');
  const filterSelect = document.getElementById('admin-filter');

  if (dateInput) {
    dateInput.value = todayISODate();
    dateInput.addEventListener('change', loadAdminData);
  }
  if (filterSelect) {
    filterSelect.addEventListener('change', loadAdminData);
  }

  document.querySelectorAll('[data-modal-close]').forEach((btn) => {
    btn.addEventListener('click', closeModal);
  });

  const modal = document.getElementById('reservation-modal');
  modal.addEventListener('click', (e) => {
    if (e.target === modal) {
      closeModal();
    }
  });

  loadAdminData();
});

