import { money, shippingText } from './order.js';
import { DEMO_MODE, demoState, allowedDemoAction } from './demo.js';
import { initialReview, transition, restoreFlow, offerKey } from './workflow.js';

function reviewList(container, items, describe) {
  container.replaceChildren(...items.map(item => {
    const row = document.createElement('li');
    row.textContent = describe(item);
    return row;
  }));
}

const requestedName = item => `№ ${item.id} · ${item.clientName} — ${item.quantity} ${item.unit}`;

export function setupReview(order, onChange) {
  const find = selector => document.querySelector(selector);
  const key = (DEMO_MODE ? 'buyer-cabinet:v1:' : 'customer:v1:') + order.number;
  const confirmation = find('#confirmation');
  const changes = find('#changes');
  const verified = find('#verified');
  const comment = find('#comment');
  const confirmButton = find('#confirm-approve');
  const sendButton = find('#send-request');
  let view;
  let storageAvailable = true;
  let snapshot;

  function read() {
    try {
      return localStorage.getItem(key);
    } catch {
      storageAvailable = false;
      find('#storage-note').hidden = false;
      return null;
    }
  }

  let raw = read();
  let saved = restoreFlow(order, raw);
  let state = saved;

  function selectDemo(id) {
    if (sync() || !allowedDemoAction(id, view.stage.id, saved?.id)) return;
    closeDialogs();
    state = demoState(order, id, saved);
    onChange(id);
  }

  function closeDialogs() {
    confirmation.close();
    changes.close();
    snapshot = null;
  }

  function sync() {
    if (!storageAvailable) return false;
    const latest = read();
    if (!storageAvailable || latest === raw) return false;
    closeDialogs();
    raw = latest;
    saved = restoreFlow(order, raw);
    state = saved;
    onChange(state?.id);
    return true;
  }

  // Вкладка могла находиться в кэше переходов, когда решение приняли в другом окне.
  window.addEventListener('pageshow', event => {
    if (event.persisted) sync();
  });
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) sync();
  });

  function apply(event) {
    if (sync()) return;
    const reset = event.type === 'reset';
    const decision = ['approve', 'request'].includes(event.type);
    if (!decision && !allowedDemoAction(event.type, view.stage.id, saved?.id)) return;
    if (decision && ['payment', 'shipping'].includes(saved?.id)) return;
    if (!reset && view.stage.id !== (state?.id ?? 'review')) return;
    const next = reset ? null : transition(order, state ?? initialReview, event);
    const updated = next ? JSON.stringify({ ...next, offer: offerKey(order) }) : null;
    try {
      if (updated) localStorage.setItem(key, updated);
      else localStorage.removeItem(key);
      storageAvailable = true;
      find('#storage-note').hidden = true;
    } catch {
      // Не подтверждаем необратимое действие, если решение потеряется при обновлении.
      storageAvailable = false;
      find('#storage-note').hidden = false;
      if (event.type === 'approve') {
        find('#approval-error').hidden = false;
        confirmButton.disabled = false;
        return;
      }
    }
    closeDialogs();
    raw = updated;
    saved = state = next;
    onChange(state?.id);
    return true;
  }

  function render(current) {
    view = current;
    const reviewing = view.stage.id === 'review';
    const afterApproval = ['payment', 'shipping'].includes(view.stage.id);
    find('.review-actions').hidden = !reviewing && !afterApproval;
    find('#approve').hidden = find('#request-change').hidden = !reviewing;
    find('#manager').hidden = !afterApproval;
    find('#approve').disabled = !view.invoice;
    find('#download').classList.toggle('muted-link', reviewing);
    const request = state?.request;
    find('#feedback').hidden = !request || !['review', 'revision'].includes(view.stage.id);
    if (find('#feedback').hidden) return;
    find('#request-text').textContent = request.comment;
    const items = view.items.filter(item => request.ids.includes(item.id));
    reviewList(find('#request-items'), items, requestedName);
    const replied = state.id === 'review';
    find('#feedback-title').textContent = replied
      ? `Предложение обновлено · Версия\u00a0${state.version}` : 'Ваш запрос на изменения';
    find('#reply-label').hidden = find('#request-label').hidden = !replied;
    const available = !items.length || items.some(item => item.status === 'matched');
    const reply = available
      ? 'Подтвердили ближайшие сроки отгрузки для доступных товаров из запроса. Сроки отмечены в списке. Состав и цены прежние.'
      : 'Поставщики подтвердили отсутствие выбранных товаров. Замен пока нет. Состав и цены предложения прежние.';
    find('#manager-reply').textContent = replied ? reply
      : DEMO_MODE ? 'Для имитации ответа выберите «Демо» → «Ответ менеджера».' : 'Запрос на рассмотрении.';
  }

  for (const button of document.querySelectorAll('[data-dismiss]')) {
    button.onclick = () => button.closest('dialog').close();
  }

  function startDecision() {
    if (sync() || view.stage.id !== 'review' || confirmation.open || changes.open) return false;
    if (['payment', 'shipping'].includes(saved?.id)) return false;
    snapshot = { version: state?.version ?? 1, total: view.counts.total };
    return true;
  }

  find('#approve').onclick = () => {
    if (!view.invoice || !startDecision()) return;
    find('#approval-error').hidden = true;
    verified.checked = false;
    confirmButton.disabled = true;
    find('.offer-summary').open = false;
    find('#offer-ref').textContent = `Заявка № ${order.number} · Версия ${snapshot.version}`;
    find('#offer-count').textContent = `Состав счёта (${view.counts.matched})`;
    find('#offer-total').textContent = money(snapshot.total);
    const included = view.items.filter(item => item.status === 'matched');
    reviewList(find('#offer-rows'), included, item => {
      const eta = shippingText(item.shippingEta).join(' ').trim();
      return `№ ${item.id} · ${item.supplierName}\n${item.quantity} ${item.unit} × ${money(item.unitPriceKopecks)} = ${money(item.lineTotalKopecks)} · ${eta}`;
    });
    const excluded = view.items.filter(item => item.status !== 'matched');
    find('.exclusions').hidden = !excluded.length;
    reviewList(find('#omitted-rows'), excluded, requestedName);
    confirmation.showModal();
    confirmation.scrollTop = 0;
  };
  verified.onchange = () => { confirmButton.disabled = !verified.checked; };
  find('#approve-form').onsubmit = event => {
    event.preventDefault();
    if (!confirmation.open || !verified.checked || confirmButton.disabled || !snapshot) return;
    confirmButton.disabled = true;
    apply({ type: 'approve', ...snapshot, confirmed: verified.checked });
  };

  function updateComment() {
    const invalid = !comment.value.trim() || comment.value.length > comment.maxLength;
    sendButton.disabled = invalid;
    find('#char-count').textContent = `${comment.value.length} / ${comment.maxLength}`;
    find('#comment-error').textContent = invalid && comment.value ? 'Введите текст запроса' : '';
  }
  comment.oninput = updateComment;
  const selectedIds = () => [...find('#choice-rows').querySelectorAll('input:checked')].map(field => Number(field.value));
  function updateSelected() {
    const count = selectedIds().length;
    find('#chosen').textContent = count ? `Выбрано ${count}` : 'Необязательно';
  }
  find('#choice-rows').onchange = updateSelected;
  find('#request-change').onclick = () => {
    if (!startDecision()) return;
    comment.value = '';
    find('.choices').open = false;
    find('#choice-rows').replaceChildren(...view.items.map(item => {
      const label = document.createElement('label');
      label.className = 'tick';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.value = item.id;
      label.append(box, requestedName(item));
      return label;
    }));
    updateSelected();
    updateComment();
    changes.showModal();
    changes.scrollTop = 0;
  };
  find('#changes-form').onsubmit = event => {
    event.preventDefault();
    updateComment();
    if (!changes.open || sendButton.disabled || !snapshot) return;
    sendButton.disabled = true;
    apply({ type: 'request', ...snapshot, ids: selectedIds(), comment: comment.value });
  };

  return {
    render, apply, selectDemo,
    get state() { return state; },
    get savedId() { return saved?.id; },
  };
}
