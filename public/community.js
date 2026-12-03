const token = localStorage.getItem('token');
if (!token) window.location.href = 'index.html';

const questionBody = document.getElementById('questionBody');
const questionUnit = document.getElementById('questionUnit');
const askBtn = document.getElementById('askBtn');
const askMessage = document.getElementById('askMessage');
const filterUnit = document.getElementById('filterUnit');
const filterBtn = document.getElementById('filterBtn');
const clearBtn = document.getElementById('clearBtn');
const thread = document.getElementById('thread');

let currentFilter = '';

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function formatDate(value) {
  return new Date(value).toLocaleString('en-GB', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'
  });
}

function senderLabel(m) {
  const badge = m.sender_role === 'lecturer' ? ' <span class="tag">Lecturer</span>' : '';
  return `${escapeHtml(m.sender)}${badge}`;
}

async function api(method, path, body) {
  const response = await fetch(path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + token
    },
    body: body ? JSON.stringify(body) : undefined
  });
  if (response.status === 401) {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    localStorage.removeItem('loggedIn');
    window.location.href = 'index.html';
    return null;
  }
  return { ok: response.ok, data: await response.json() };
}

async function loadFeed() {
  const path = '/api/messages' + (currentFilter ? '?unit=' + encodeURIComponent(currentFilter) : '');
  const result = await api('GET', path);
  if (!result) return;
  if (!result.ok) {
    thread.innerHTML = '<p class="error">' + escapeHtml(result.data.error) + '</p>';
    return;
  }

  const messages = result.data;
  const questions = messages.filter(m => m.parent_id === null);

  if (questions.length === 0) {
    thread.innerHTML = '<p>No questions yet. Be the first to ask.</p>';
    return;
  }

  thread.innerHTML = questions.map(q => {
    const unitName = q.unit_code === 'GENERAL' ? 'General' : q.unit_code;
    const replies = messages.filter(m => m.parent_id === q.id).map(r =>
      `<div class="reply">
        <p>${escapeHtml(r.body)}</p>
        <small>${senderLabel(r)} · ${formatDate(r.created_at)}</small>
      </div>`
    ).join('');

    return `<article class="announcement">
      <span class="tag club">${escapeHtml(unitName)}</span>
      <h3>${escapeHtml(q.body)}</h3>
      <small>${senderLabel(q)} · ${formatDate(q.created_at)}</small>
      <div class="replies">${replies}</div>
      <div class="reply-box">
        <input type="text" class="reply-input" placeholder="Write an answer">
        <button class="reply-btn" data-id="${q.id}">Reply</button>
      </div>
    </article>`;
  }).join('');
}

askBtn.addEventListener('click', async function () {
  const body = questionBody.value.trim();
  if (body === '') {
    askMessage.textContent = 'Type your question first.';
    askMessage.className = 'error';
    return;
  }

  const result = await api('POST', '/api/messages', {
    unit_code: questionUnit.value.trim(),
    body
  });
  if (!result) return;
  if (!result.ok) {
    askMessage.textContent = result.data.error;
    askMessage.className = 'error';
    return;
  }

  askMessage.textContent = 'Question posted.';
  askMessage.className = 'success';
  questionBody.value = '';
  questionUnit.value = '';
  loadFeed();
});

filterBtn.addEventListener('click', function () {
  currentFilter = filterUnit.value.trim().toUpperCase();
  loadFeed();
});

clearBtn.addEventListener('click', function () {
  currentFilter = '';
  filterUnit.value = '';
  loadFeed();
});

thread.addEventListener('click', async function (e) {
  const btn = e.target.closest('.reply-btn');
  if (!btn) return;

  const input = btn.parentElement.querySelector('.reply-input');
  const body = input.value.trim();
  if (body === '') return;

  const result = await api('POST', '/api/messages', {
    body,
    parent_id: Number(btn.dataset.id)
  });
  if (!result) return;
  if (!result.ok) {
    alert(result.data.error);
    return;
  }
  loadFeed();
});

loadFeed();