import { DEMO_MODE } from './demo.js';

// Обращения привязаны к заявке, но не участвуют в согласовании или оплате.
export function setupContact(order) {
  const find = selector => document.querySelector(selector);
  const key = `buyer-cabinet:messages:${DEMO_MODE ? 'demo' : 'customer'}:${order.number}`;
  const dialog = find('#manager-dialog');
  const field = find('#manager-question');
  const send = find('#manager-send');
  let messages = [];
  let memoryOnly = false;

  function store() {
    try {
      if (messages.length) localStorage.setItem(key, JSON.stringify(messages));
      else localStorage.removeItem(key);
      memoryOnly = false;
    } catch {
      memoryOnly = true;
      find('#storage-note').hidden = false;
    }
  }

  function read() {
    if (memoryOnly) return;
    try {
      const data = JSON.parse(localStorage.getItem(key) || '[]');
      messages = Array.isArray(data) ? data.filter(item => typeof item?.text === 'string' &&
        item.text.length <= field.maxLength && typeof item.date === 'string') : [];
    } catch {
      messages = [];
    }
  }

  function showHistory() {
    find('#manager-history').hidden = !messages.length;
    find('#manager-total').textContent = `(${messages.length})`;
    find('#manager-list').replaceChildren(...messages.map(item => {
      const entry = document.createElement('li');
      const date = document.createElement('small');
      date.textContent = item.date;
      entry.append(date, item.text);
      return entry;
    }));
  }

  function validate() {
    send.disabled = !field.value.trim() || field.value.length > field.maxLength;
    find('#manager-count').textContent = `${field.value.length} / ${field.maxLength}`;
    find('#manager-error').textContent = send.disabled && field.value ? 'Введите текст вопроса' : '';
  }

  field.oninput = validate;
  find('#manager').onclick = () => {
    read();
    showHistory();
    find('#manager-ref').textContent = `Заявка № ${order.number} · Почта для ответа — ${order.payer.email}`;
    find('#manager-history').open = false;
    find('#manager-compose').hidden = false;
    find('#manager-sent').hidden = true;
    field.value = '';
    validate();
    dialog.showModal();
    dialog.scrollTop = 0;
  };
  find('#manager-form').onsubmit = event => {
    event.preventDefault();
    if (!dialog.open || find('#manager-compose').hidden) return;
    validate();
    if (send.disabled) return;
    send.disabled = true;
    read();
    const date = new Date().toLocaleString('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });
    messages.unshift({ text: field.value.trim(), date });
    store();
    showHistory();
    find('#manager-history').open = true;
    find('#manager-compose').hidden = true;
    find('#manager-sent').hidden = false;
    find('#manager-sent button').focus();
    dialog.scrollTop = 0;
  };

  return {
    reset() {
      messages = [];
      store();
    },
  };
}
