/**
 * PwdPie - Renderer Process
 * UI логика менеджера секретов (Pie DS + UX 2.0: типизированные записи)
 */

// ===== ТИПЫ ЗАПИСЕЙ =====
// Единый источник истины: какие поля у типа, как он выглядит и что показывать на карточке.
const FIELD_DEFS = {
  username: { label: 'Логин',           kind: 'text' },
  password: { label: 'Пароль',          kind: 'secret' },
  url:      { label: 'URL',             kind: 'url' },
  service:  { label: 'Сервис',          kind: 'text' },
  key_id:   { label: 'Key ID',          kind: 'text', mono: true },
  secret:   { label: 'Secret',          kind: 'secret' },
  host:     { label: 'Host / IP',       kind: 'text', mono: true },
  port:     { label: 'Порт',            kind: 'text', mono: true },
  ssh_key:  { label: 'SSH-ключ',        kind: 'secret' },
  database: { label: 'База',            kind: 'text', mono: true },
  network:  { label: 'Сеть',            kind: 'text' },
  address:  { label: 'Адрес',           kind: 'text', mono: true },
  seed:     { label: 'Seed-фраза',      kind: 'seed' },
  content:  { label: 'Текст',           kind: 'secret' }
};

// quick — поля-чипы на карточке (порядок = приоритет, максимум 2 осмысленных)
const ENTRY_TYPES = {
  login: {
    label: 'Логин', plural: 'Логины', icon: 'i-key', tone: 1,
    fields: ['username', 'password', 'url'],
    quick: ['password', 'username'],
    subtitle: (e) => val(e, 'username') || val(e, 'url')
  },
  api_key: {
    label: 'API-ключ', plural: 'API-ключи', icon: 'i-terminal', tone: 5,
    fields: ['service', 'key_id', 'secret', 'url'],
    quick: ['secret', 'key_id'],
    subtitle: (e) => val(e, 'service') || val(e, 'key_id')
  },
  server: {
    label: 'Сервер', plural: 'Сервера', icon: 'i-server', tone: 3,
    fields: ['host', 'port', 'username', 'password', 'ssh_key'],
    quick: ['password', 'host'],
    subtitle: (e) => val(e, 'host')
      ? (val(e, 'username') ? `${val(e, 'username')}@${val(e, 'host')}` : val(e, 'host'))
      : ''
  },
  database: {
    label: 'База данных', plural: 'Базы данных', icon: 'i-database', tone: 7,
    fields: ['host', 'port', 'database', 'username', 'password'],
    quick: ['password', 'host'],
    subtitle: (e) => [val(e, 'database'), val(e, 'host')].filter(Boolean).join(' @ ')
  },
  wallet: {
    label: 'Кошелёк', plural: 'Кошельки', icon: 'i-wallet', tone: 6,
    fields: ['network', 'address', 'seed', 'password'],
    quick: ['address', 'seed'],
    subtitle: (e) => val(e, 'network') || shortAddress(val(e, 'address'))
  },
  note: {
    label: 'Заметка', plural: 'Заметки', icon: 'i-note', tone: 4,
    fields: ['content'],
    quick: ['content'],
    subtitle: () => 'Защищённая заметка'
  }
};

// Записи без type (старый формат) и с неизвестным type трактуются как login
function typeOf(entry) {
  return ENTRY_TYPES[entry.type] ? entry.type : 'login';
}

// Мусорные значения из миграции v1 ('-') не показываем в несекретных местах.
// К секретам НЕ применяется: пароль '-' — легитимное значение.
const JUNK_VALUES = new Set(['-', '–', '—', '?', 'n/a', 'none', 'null']);

function hasValue(v) {
  if (v == null) return false;
  const s = String(v).trim();
  return s.length > 0 && !JUNK_VALUES.has(s.toLowerCase());
}

function val(entry, key) {
  return hasValue(entry[key]) ? String(entry[key]).trim() : '';
}

function shortAddress(address) {
  if (!address) return '';
  return address.length > 14 ? `${address.slice(0, 6)}…${address.slice(-4)}` : address;
}

function isSecretKind(kind) {
  return kind === 'secret' || kind === 'seed';
}

// ===== ИКОНКИ СЕРВИСОВ =====

// Загрузка favicon — единственная сетевая активность приложения,
// поэтому строго opt-in: по умолчанию выключено.
const faviconSettings = {
  KEY: 'pwdpie-service-icons',

  get enabled() {
    return localStorage.getItem(this.KEY) === 'on';
  },

  toggle() {
    localStorage.setItem(this.KEY, this.enabled ? 'off' : 'on');
    this.reflect();
  },

  reflect() {
    elements.faviconToggle.classList.toggle('is-active', this.enabled);
    elements.faviconToggle.setAttribute('aria-pressed', String(this.enabled));
  }
};

function entryServiceDomain(entry) {
  if (typeof extractServiceDomain !== 'function') return null;
  const domain = extractServiceDomain(entry);
  return isValidFaviconDomain(domain) ? domain : null;
}

function entryIconHtml(entry, cfg) {
  const domain = entryServiceDomain(entry);
  return `
    <span class="entry-icon" data-domain="${domain || ''}" aria-hidden="true">
      <img class="entry-service-icon is-hidden" alt="" width="24" height="24">
      <svg class="icon entry-type-icon"><use href="#${cfg.icon}"/></svg>
    </span>`;
}

function resetEntryIcon(el) {
  const img = el.querySelector('.entry-service-icon');
  const svg = el.querySelector('.entry-type-icon');
  if (img) {
    img.removeAttribute('src');
    img.classList.add('is-hidden');
  }
  if (svg) svg.classList.remove('is-hidden');
  el.classList.remove('has-service-icon');
}

function applyServiceIcon(el, dataUrl) {
  const img = el.querySelector('.entry-service-icon');
  const svg = el.querySelector('.entry-type-icon');
  if (!img || !dataUrl) return;

  img.src = dataUrl;
  img.classList.remove('is-hidden');
  svg?.classList.add('is-hidden');
  el.classList.add('has-service-icon');
}

async function resolveFavicon(domain) {
  if (!domain) return null;
  if (state.faviconCache.has(domain)) {
    return state.faviconCache.get(domain);
  }

  try {
    const res = await window.api.getFavicon(domain);
    const dataUrl = res.success ? res.dataUrl : null;
    state.faviconCache.set(domain, dataUrl);
    return dataUrl;
  } catch {
    state.faviconCache.set(domain, null);
    return null;
  }
}

async function hydrateEntryIcons(root = elements.entriesList) {
  if (!faviconSettings.enabled) return;
  const icons = root.querySelectorAll('.entry-icon[data-domain]');
  const domains = [...new Set(
    [...icons].map(el => el.dataset.domain).filter(Boolean)
  )];

  await Promise.all(domains.map(async (domain) => {
    const dataUrl = await resolveFavicon(domain);
    if (!dataUrl) return;

    icons.forEach(el => {
      if (el.dataset.domain === domain) applyServiceIcon(el, dataUrl);
    });
  }));
}

async function hydrateViewIcon(entry, cfg) {
  const el = elements.viewTypeIcon;
  resetEntryIcon(el);
  elements.viewTypeIcon.className = `entry-icon tone-${cfg.tone}`;
  el.querySelector('.entry-type-icon use')?.setAttribute('href', `#${cfg.icon}`);

  const domain = entryServiceDomain(entry);
  el.dataset.domain = domain || '';
  if (!domain || !faviconSettings.enabled) return;

  const dataUrl = await resolveFavicon(domain);
  if (dataUrl) applyServiceIcon(el, dataUrl);
}

// ===== СОСТОЯНИЕ =====
const state = {
  entries: [],
  currentEntry: null,
  isNewVault: false,
  activeType: 'all',   // фильтр сайдбара
  formType: 'login',   // тип в открытой форме
  genTarget: null,     // input, в который пишет генератор
  faviconCache: new Map() // domain → dataUrl | null
};

// ===== DOM ЭЛЕМЕНТЫ =====
const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => document.querySelectorAll(selector);

const elements = {
  // Экраны
  authScreen: $('#auth-screen'),
  mainScreen: $('#main-screen'),

  // Авторизация
  authForm: $('#auth-form'),
  masterPassword: $('#master-password'),
  masterStrength: $('#master-strength'),
  confirmGroup: $('#confirm-group'),
  confirmPassword: $('#confirm-password'),
  authBtn: $('#auth-btn'),
  authError: $('#auth-error'),

  // Главный экран
  sidebar: $('#sidebar'),
  searchInput: $('#search-input'),
  addBtn: $('#add-btn'),
  lockBtn: $('#lock-btn'),
  entriesList: $('#entries-list'),
  emptyState: $('#empty-state'),
  themeSwitcher: $('#theme-switcher'),
  faviconToggle: $('#favicon-toggle'),

  // Модал записи
  entryModal: $('#entry-modal'),
  modalTitle: $('#modal-title'),
  modalClose: $('#modal-close'),
  entryForm: $('#entry-form'),
  entryId: $('#entry-id'),
  entryTitle: $('#entry-title'),
  entryNotes: $('#entry-notes'),
  typePicker: $('#type-picker'),
  generatorPanel: $('#generator-panel'),
  genLength: $('#gen-length'),
  genLengthValue: $('#gen-length-value'),
  genUppercase: $('#gen-uppercase'),
  genLowercase: $('#gen-lowercase'),
  genNumbers: $('#gen-numbers'),
  genSymbols: $('#gen-symbols'),
  regenerateBtn: $('#regenerate-btn'),
  cancelBtn: $('#cancel-btn'),

  // Модал просмотра
  viewModal: $('#view-modal'),
  viewTitle: $('#view-title'),
  viewClose: $('#view-close'),
  viewTypeIcon: $('#view-type-icon'),
  viewTypeBadge: $('#view-type-badge'),
  viewFields: $('#view-fields'),
  editEntryBtn: $('#edit-entry-btn'),
  deleteEntryBtn: $('#delete-entry-btn'),

  // Confirm-диалог
  confirmModal: $('#confirm-modal'),
  confirmText: $('#confirm-text'),
  confirmOk: $('#confirm-ok'),
  confirmCancel: $('#confirm-cancel'),

  // Toast
  toastContainer: $('#toast-container')
};

// ===== ТЕМЫ =====
const themeManager = {
  KEY: 'pwdpie-theme',

  init() {
    this.apply(localStorage.getItem(this.KEY) || 'auto');
  },

  apply(mode) {
    if (mode === 'auto') {
      document.documentElement.removeAttribute('data-theme');
    } else {
      document.documentElement.dataset.theme = mode;
    }
    localStorage.setItem(this.KEY, mode);
    window.api.setTheme(mode);

    elements.themeSwitcher.querySelectorAll('.segmented-btn').forEach(btn => {
      const active = btn.dataset.themeMode === mode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }
};

// ===== МОДАЛЫ: стек + фокус-трап =====
const modalStack = [];

const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

function openModal(modalEl) {
  modalStack.push({ el: modalEl, prevFocus: document.activeElement });
  modalEl.classList.remove('is-closing');
  modalEl.classList.add('is-open');

  const focusable = modalEl.querySelectorAll(FOCUSABLE);
  if (focusable.length) focusable[0].focus();
}

function closeModal(modalEl) {
  const idx = modalStack.findIndex(m => m.el === modalEl);
  if (idx === -1) return;
  const [entry] = modalStack.splice(idx, 1);

  modalEl.classList.add('is-closing');
  const finish = () => {
    modalEl.classList.remove('is-open', 'is-closing');
  };
  const content = modalEl.querySelector('.modal-content');
  content.addEventListener('animationend', finish, { once: true });
  // Страховка, если анимации отключены (reduced motion)
  setTimeout(finish, 350);

  if (entry.prevFocus && document.contains(entry.prevFocus)) {
    entry.prevFocus.focus();
  }
}

function topModal() {
  return modalStack.at(-1)?.el ?? null;
}

function trapFocusKeydown(e) {
  const modal = topModal();
  if (!modal || e.key !== 'Tab') return;

  const focusable = [...modal.querySelectorAll(FOCUSABLE)].filter(el => el.offsetParent !== null);
  if (!focusable.length) return;

  const first = focusable[0];
  const last = focusable[focusable.length - 1];

  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

// ===== CONFIRM-ДИАЛОГ =====
function confirmDialog(message) {
  return new Promise((resolve) => {
    elements.confirmText.textContent = message;
    openModal(elements.confirmModal);

    const done = (result) => {
      elements.confirmOk.removeEventListener('click', onOk);
      elements.confirmCancel.removeEventListener('click', onCancel);
      closeModal(elements.confirmModal);
      resolve(result);
    };
    const onOk = () => done(true);
    const onCancel = () => done(false);

    elements.confirmOk.addEventListener('click', onOk);
    elements.confirmCancel.addEventListener('click', onCancel);
  });
}

// ===== ИНИЦИАЛИЗАЦИЯ =====
async function init() {
  if (navigator.platform.toLowerCase().includes('mac')) {
    document.body.classList.add('platform-darwin');
  }

  themeManager.init();

  const vaultExists = await window.api.vaultExists();
  state.isNewVault = !vaultExists;

  if (state.isNewVault) {
    elements.confirmGroup.classList.remove('is-hidden');
    elements.masterStrength.classList.remove('is-hidden');
    elements.authBtn.querySelector('.btn-text').textContent = 'Создать хранилище';
  }

  bindEvents();
}

// ===== ПРИВЯЗКА СОБЫТИЙ =====
function bindEvents() {
  // Форма авторизации
  elements.authForm.addEventListener('submit', handleAuth);

  // Индикатор стойкости мастер-пароля (при создании)
  elements.masterPassword.addEventListener('input', () => {
    if (!state.isNewVault) return;
    elements.masterStrength.dataset.level = String(estimateStrength(elements.masterPassword.value));
  });

  // Toggle password visibility (статичные инпуты формы и авторизации)
  $$('.toggle-password').forEach(btn => {
    btn.addEventListener('click', () => {
      const input = $(`#${btn.dataset.target}`);
      const visible = input.type === 'password';
      input.type = visible ? 'text' : 'password';
      setEyeIcon(btn, visible);
    });
  });

  // Темы
  elements.themeSwitcher.querySelectorAll('.segmented-btn').forEach(btn => {
    btn.addEventListener('click', () => themeManager.apply(btn.dataset.themeMode));
  });

  // Иконки сервисов (opt-in): перерисовка применяет/скрывает favicon
  faviconSettings.reflect();
  elements.faviconToggle.addEventListener('click', () => {
    faviconSettings.toggle();
    if (elements.mainScreen.classList.contains('is-active')) {
      renderEntries(elements.searchInput.value);
    }
  });

  // Сайдбар: фильтр по типу
  elements.sidebar.querySelectorAll('.nav-item').forEach(btn => {
    btn.addEventListener('click', () => {
      state.activeType = btn.dataset.typeFilter;
      renderEntries(elements.searchInput.value);
    });
  });

  // Главный экран
  elements.searchInput.addEventListener('input', handleSearch);
  elements.addBtn.addEventListener('click', openAddModal);
  elements.lockBtn.addEventListener('click', handleLock);

  // Модал записи
  elements.modalClose.addEventListener('click', closeEntryModal);
  elements.entryModal.querySelector('.modal-backdrop').addEventListener('click', closeEntryModal);
  elements.entryForm.addEventListener('submit', handleSaveEntry);
  elements.cancelBtn.addEventListener('click', closeEntryModal);

  // Выбор типа записи
  elements.typePicker.querySelectorAll('.type-chip').forEach(chip => {
    chip.addEventListener('click', () => setFormType(chip.dataset.type));
  });

  // Генератор паролей: кубик у каждого секретного поля
  $$('.gen-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.genTarget = $(`#${btn.dataset.genTarget}`);
      toggleGenerator();
    });
  });
  elements.genLength.addEventListener('input', updateLengthValue);
  elements.regenerateBtn.addEventListener('click', generatePassword);

  // Модал просмотра
  elements.viewClose.addEventListener('click', closeViewModal);
  elements.viewModal.querySelector('.modal-backdrop').addEventListener('click', closeViewModal);
  elements.editEntryBtn.addEventListener('click', handleEditFromView);
  elements.deleteEntryBtn.addEventListener('click', handleDeleteEntry);

  // Просмотр: делегирование reveal/copy (значения берутся из state, не из DOM)
  elements.viewFields.addEventListener('click', handleViewFieldsClick);

  // Confirm-диалог: клик по фону = отмена (кнопка cancel получит синтетический клик)
  elements.confirmModal.querySelector('.modal-backdrop').addEventListener('click', () => {
    elements.confirmCancel.click();
  });

  // Клавиатура: Escape закрывает верхний модал, Tab — фокус-трап, Cmd/Ctrl+F — поиск
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const modal = topModal();
      if (modal === elements.confirmModal) {
        elements.confirmCancel.click();
      } else if (modal === elements.entryModal) {
        closeEntryModal();
      } else if (modal === elements.viewModal) {
        closeViewModal();
      }
      return;
    }

    trapFocusKeydown(e);

    if ((e.metaKey || e.ctrlKey) && e.key === 'f' && elements.mainScreen.classList.contains('is-active')) {
      e.preventDefault();
      elements.searchInput.focus();
    }
  });
}

// ===== ИКОНКИ =====
function setEyeIcon(btn, visible) {
  btn.querySelector('use').setAttribute('href', visible ? '#i-eye-off' : '#i-eye');
  btn.setAttribute('aria-label', visible ? 'Скрыть' : 'Показать');
}

function setCopiedIcon(btn) {
  const use = btn.querySelector('use');
  use.setAttribute('href', '#i-check');
  setTimeout(() => use.setAttribute('href', '#i-copy'), 1500);
}

// ===== СТОЙКОСТЬ ПАРОЛЯ =====
function estimateStrength(password) {
  if (!password) return 0;
  let score = 0;
  if (password.length >= 8) score++;
  if (password.length >= 14) score++;
  const classes = [/[a-zа-яё]/, /[A-ZА-ЯЁ]/, /[0-9]/, /[^a-zA-Zа-яА-ЯёЁ0-9]/].filter(re => re.test(password)).length;
  if (classes >= 3) score++;
  if (classes === 4 && password.length >= 12) score++;
  return score;
}

// ===== АВТОРИЗАЦИЯ =====
async function handleAuth(e) {
  e.preventDefault();

  const password = elements.masterPassword.value;
  elements.authError.textContent = '';

  elements.authBtn.classList.add('is-loading');
  elements.authBtn.disabled = true;

  try {
    if (state.isNewVault) {
      const confirm = elements.confirmPassword.value;

      if (password !== confirm) {
        throw new Error('Пароли не совпадают');
      }

      if (password.length < 8) {
        throw new Error('Минимум 8 символов');
      }

      const result = await window.api.vaultCreate(password);
      if (!result.success) {
        throw new Error(result.error);
      }

      state.entries = [];
      showToast('Хранилище создано', 'success');
    } else {
      const result = await window.api.vaultUnlock(password);
      if (!result.success) {
        throw new Error(result.error);
      }

      // Миграция старого формата: записи без type становятся логинами.
      // Файл на диске не трогаем — тип сохранится при первом изменении записи.
      state.entries = (result.data.entries || []).map(en => en.type ? en : { ...en, type: 'login' });
    }

    // Переходим на главный экран
    elements.authScreen.classList.remove('is-active');
    elements.mainScreen.classList.add('is-active');
    elements.masterPassword.value = '';
    elements.confirmPassword.value = '';
    delete elements.masterStrength.dataset.level;

    state.activeType = 'all';
    elements.searchInput.value = '';
    renderEntries();
  } catch (error) {
    elements.authError.textContent = error.message;
  } finally {
    elements.authBtn.classList.remove('is-loading');
    elements.authBtn.disabled = false;
  }
}

async function handleLock() {
  await window.api.vaultLock();

  state.entries = [];
  state.currentEntry = null;

  elements.mainScreen.classList.remove('is-active');
  elements.authScreen.classList.add('is-active');

  state.isNewVault = false;
  elements.confirmGroup.classList.add('is-hidden');
  elements.masterStrength.classList.add('is-hidden');
  elements.authBtn.querySelector('.btn-text').textContent = 'Войти';
  elements.masterPassword.focus();

  showToast('Заблокировано', 'success');
}

// ===== САЙДБАР =====
function renderSidebar() {
  const counts = {};
  for (const entry of state.entries) {
    const t = typeOf(entry);
    counts[t] = (counts[t] || 0) + 1;
  }

  elements.sidebar.querySelectorAll('.nav-item').forEach(btn => {
    const t = btn.dataset.typeFilter;
    btn.querySelector('.nav-count').textContent = String(t === 'all' ? state.entries.length : (counts[t] || 0));
    const active = state.activeType === t;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-current', String(active));
  });
}

// ===== ПОИСК =====
function matchesSearch(entry, query) {
  if (!query) return true;
  const cfg = ENTRY_TYPES[typeOf(entry)];
  const haystack = [
    entry.title,
    entry.notes,
    ...cfg.fields
      .filter(key => !isSecretKind(FIELD_DEFS[key].kind))
      .map(key => entry[key])
      .filter(hasValue)
  ];
  return haystack.some(v => v && String(v).toLowerCase().includes(query));
}

function handleSearch(e) {
  renderEntries(e.target.value);
}

// ===== СПИСОК ЗАПИСЕЙ =====
function renderEntries(filter = '') {
  renderSidebar();

  const query = filter.toLowerCase().trim();
  const visible = state.entries.filter(entry =>
    (state.activeType === 'all' || typeOf(entry) === state.activeType) &&
    matchesSearch(entry, query)
  );

  if (visible.length === 0) {
    elements.entriesList.innerHTML = '';
    elements.emptyState.classList.remove('is-hidden');

    const isSearching = query.length > 0;
    const typeCfg = ENTRY_TYPES[state.activeType];
    elements.emptyState.querySelector('[data-empty-title]').textContent =
      isSearching ? 'Ничего не найдено' : (typeCfg ? `${typeCfg.plural}: пусто` : 'Пока пусто');
    elements.emptyState.querySelector('[data-empty-text]').textContent =
      isSearching ? 'Попробуй другой запрос'
        : (typeCfg ? `Нажми «Добавить» — тип «${typeCfg.label}» подставится сам` : 'Добавь первую запись');
    return;
  }

  elements.emptyState.classList.add('is-hidden');
  elements.entriesList.innerHTML = visible.map(entry => {
    const cfg = ENTRY_TYPES[typeOf(entry)];
    const subtitle = cfg.subtitle(entry);
    const chips = (cfg.quick || []).map(key => chipHtml(entry, key)).join('');
    return `
    <div class="entry-card tone-${cfg.tone}" data-id="${entry.id}" tabindex="0" role="button" aria-label="${escapeHtml(entry.title)}">
      ${entryIconHtml(entry, cfg)}
      <div class="entry-info">
        <div class="entry-title">${escapeHtml(entry.title)}</div>
        ${subtitle ? `<div class="entry-subtitle mono">${escapeHtml(subtitle)}</div>` : ''}
      </div>
      ${chips ? `<div class="entry-chips">${chips}</div>` : ''}
    </div>
  `;
  }).join('');

  elements.entriesList.querySelectorAll('.entry-card').forEach(card => {
    card.addEventListener('click', (e) => {
      if (!e.target.closest('.chip')) {
        openViewModal(card.dataset.id);
      }
    });
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.target.closest('.chip')) {
        openViewModal(card.dataset.id);
      }
    });
  });

  elements.entriesList.querySelectorAll('.chip').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      copyField(btn.dataset.id, btn.dataset.key, btn);
    });
  });

  hydrateEntryIcons();
}

// Копи-чип поля на карточке. Секрет — только лейбл (значение не попадает в DOM);
// несекретное поле — усечённое значение, чтобы было видно, что копируешь.
function chipHtml(entry, key) {
  const def = FIELD_DEFS[key];
  const secret = isSecretKind(def.kind);
  const exists = secret ? Boolean(entry[key]) : hasValue(entry[key]);
  if (!exists) return '';

  const text = secret ? def.label : truncateChip(String(entry[key]).trim());
  const mono = !secret && def.mono ? ' mono' : '';
  return `
    <button type="button" class="chip" data-id="${entry.id}" data-key="${key}"
            title="Скопировать: ${def.label}" aria-label="Скопировать ${def.label}">
      <svg class="icon icon-sm" aria-hidden="true"><use href="#i-copy"/></svg>
      <span class="chip-text${mono}">${escapeHtml(text)}</span>
    </button>`;
}

function truncateChip(s) {
  return s.length > 18 ? `${s.slice(0, 8)}…${s.slice(-6)}` : s;
}

// Копирование поля с карточки: значение всегда из state, не из DOM
async function copyField(id, key, btn) {
  const entry = state.entries.find(e => e.id === id);
  if (!entry || entry[key] == null) return;

  await navigator.clipboard.writeText(String(entry[key]));
  playSound('copy');
  setCopiedIcon(btn);
  btn.classList.add('is-copied');
  setTimeout(() => btn.classList.remove('is-copied'), 1500);
  showToast(`${FIELD_DEFS[key].label}: скопировано`, 'success');
}

// ===== ФОРМА ЗАПИСИ =====
function setFormType(type) {
  state.formType = type;
  elements.entryForm.dataset.type = type;

  elements.entryForm.querySelectorAll('[data-type-section]').forEach(section => {
    const active = section.dataset.typeSection === type;
    section.classList.toggle('is-hidden', !active);
    // disabled-инпуты не валидируются и не сериализуются
    section.querySelectorAll('input, textarea').forEach(input => {
      input.disabled = !active;
    });
  });

  elements.typePicker.querySelectorAll('.type-chip').forEach(chip => {
    const active = chip.dataset.type === type;
    chip.classList.toggle('is-active', active);
    chip.setAttribute('aria-pressed', String(active));
  });
}

// Заполняет инпуты всех секций из entry — смена типа при редактировании
// сразу показывает существующие значения (username, password и т.д.)
function fillForm(entry) {
  elements.entryForm.querySelectorAll('[data-field]').forEach(input => {
    input.value = entry?.[input.dataset.field] ?? '';
    // Маскированные инпуты могли остаться раскрытыми (глаз/генератор) — вернуть маску
    if (input.tagName === 'INPUT' && ['password', 'secret'].includes(input.dataset.field)) {
      input.type = 'password';
    }
  });
  elements.entryForm.querySelectorAll('.toggle-password').forEach(btn => setEyeIcon(btn, false));
}

function collectFields(type) {
  const data = {};
  const section = elements.entryForm.querySelector(`[data-type-section="${type}"]`);
  section.querySelectorAll('[data-field]').forEach(input => {
    data[input.dataset.field] = input.value.trim();
  });
  return data;
}

function openAddModal() {
  state.currentEntry = null;
  elements.modalTitle.textContent = 'Новая запись';
  elements.entryForm.reset();
  elements.entryId.value = '';
  fillForm(null);
  // Активная вкладка сайдбара предвыбирает тип
  setFormType(ENTRY_TYPES[state.activeType] ? state.activeType : 'login');
  elements.generatorPanel.classList.remove('is-open');
  openModal(elements.entryModal);
  elements.entryTitle.focus();
}

function openEditModal(entry) {
  state.currentEntry = entry;
  elements.modalTitle.textContent = 'Редактировать';
  elements.entryForm.reset();
  elements.entryId.value = entry.id;
  elements.entryTitle.value = entry.title;
  elements.entryNotes.value = entry.notes || '';
  fillForm(entry);
  setFormType(typeOf(entry));
  elements.generatorPanel.classList.remove('is-open');
  openModal(elements.entryModal);
  elements.entryTitle.focus();
}

function closeEntryModal() {
  closeModal(elements.entryModal);
  elements.entryForm.reset();
  fillForm(null);
  state.currentEntry = null;
}

async function handleSaveEntry(e) {
  e.preventDefault();

  const title = elements.entryTitle.value.trim();
  if (!title) {
    showToast('Укажи название', 'error');
    elements.entryTitle.focus();
    return;
  }

  // Merge поверх исходной записи: поля других типов не теряются при смене типа
  const base = state.currentEntry ? { ...state.currentEntry } : {};
  delete base.id;
  delete base.created;
  delete base.updated;

  const entryData = {
    ...base,
    type: state.formType,
    title,
    notes: elements.entryNotes.value.trim(),
    ...collectFields(state.formType)
  };

  try {
    if (elements.entryId.value) {
      const result = await window.api.updateEntry(elements.entryId.value, entryData);
      if (!result.success) throw new Error(result.error);

      const index = state.entries.findIndex(en => en.id === elements.entryId.value);
      if (index !== -1) {
        state.entries[index] = result.data;
      }

      showToast('Обновлено', 'success');
    } else {
      const result = await window.api.addEntry(entryData);
      if (!result.success) throw new Error(result.error);

      state.entries.unshift(result.data);
      playSound('save');
      showToast('Добавлено', 'success');
    }

    closeEntryModal();
    renderEntries(elements.searchInput.value);
  } catch (error) {
    showToast(error.message, 'error');
  }
}

// ===== МОДАЛ ПРОСМОТРА =====
function openViewModal(id) {
  const entry = state.entries.find(en => en.id === id);
  if (!entry) return;

  state.currentEntry = entry;
  const type = typeOf(entry);
  const cfg = ENTRY_TYPES[type];

  elements.viewTitle.textContent = entry.title;
  elements.viewTypeBadge.textContent = cfg.label;
  elements.viewTypeBadge.className = `type-badge tone-${cfg.tone}`;
  hydrateViewIcon(entry, cfg);

  // Секретные значения в DOM не попадают — только маска; reveal берёт их из state.
  // Junk-фильтр только для несекретных полей: секрет '-' — легитимное значение.
  const rows = cfg.fields
    .filter(key => (isSecretKind(FIELD_DEFS[key].kind) ? entry[key] : hasValue(entry[key])))
    .map(key => viewFieldHtml(key, entry[key], FIELD_DEFS[key]));

  if (entry.notes) {
    rows.push(`
      <div class="view-field">
        <span class="field-label">Заметки</span>
        <p class="field-value notes">${escapeHtml(entry.notes)}</p>
      </div>`);
  }

  elements.viewFields.innerHTML = rows.length
    ? rows.join('')
    : '<p class="field-value notes">Нет заполненных полей</p>';

  openModal(elements.viewModal);
}

function viewFieldHtml(key, value, def) {
  const secret = isSecretKind(def.kind);
  const mono = secret || def.mono ? ' mono' : '';

  let valueHtml;
  if (def.kind === 'url' && /^https?:\/\//i.test(value)) {
    // Кликабельны только http(s)-ссылки; открытие — через shell.openExternal в main
    valueHtml = `<a class="field-value link" href="${escapeHtml(value)}" target="_blank" rel="noopener">${escapeHtml(value)}</a>`;
  } else if (secret) {
    valueHtml = `<span class="field-value${mono} masked">••••••••</span>`;
  } else {
    valueHtml = `<span class="field-value${mono}">${escapeHtml(value)}</span>`;
  }

  return `
    <div class="view-field" data-field="${key}" data-kind="${def.kind}">
      <span class="field-label">${def.label}</span>
      <div class="field-value-wrapper">
        ${valueHtml}
        ${secret ? `
        <button type="button" class="btn ghost icon-only sm toggle-mask" aria-label="Показать">
          <svg class="icon icon-sm" aria-hidden="true"><use href="#i-eye"/></svg>
        </button>` : ''}
        <button type="button" class="btn ghost icon-only sm copy-btn" aria-label="Копировать">
          <svg class="icon icon-sm" aria-hidden="true"><use href="#i-copy"/></svg>
        </button>
      </div>
    </div>`;
}

async function handleViewFieldsClick(e) {
  const row = e.target.closest('.view-field[data-field]');
  if (!row || !state.currentEntry) return;

  const key = row.dataset.field;
  const value = state.currentEntry[key];
  if (value == null) return;

  const copyBtn = e.target.closest('.copy-btn');
  if (copyBtn) {
    await navigator.clipboard.writeText(value);
    playSound('copy');
    setCopiedIcon(copyBtn);
    showToast(`${FIELD_DEFS[key].label}: скопировано`, 'success');
    return;
  }

  const maskBtn = e.target.closest('.toggle-mask');
  if (maskBtn) {
    toggleReveal(row, maskBtn, value);
  }
}

function toggleReveal(row, btn, value) {
  const valueEl = row.querySelector('.field-value');
  const masked = valueEl.classList.contains('masked');

  if (masked) {
    if (row.dataset.kind === 'seed') {
      valueEl.innerHTML = `<ol class="seed-grid">${
        value.trim().split(/\s+/).map(word => `<li>${escapeHtml(word)}</li>`).join('')
      }</ol>`;
    } else {
      valueEl.textContent = value;
    }
    valueEl.classList.remove('masked');
    setEyeIcon(btn, true);
  } else {
    valueEl.textContent = '••••••••';
    valueEl.classList.add('masked');
    setEyeIcon(btn, false);
  }
}

function closeViewModal() {
  closeModal(elements.viewModal);
  // Очистка: раскрытые секреты не должны оставаться в DOM скрытого модала
  elements.viewFields.innerHTML = '';
  state.currentEntry = null;
}

function handleEditFromView() {
  const entry = state.currentEntry;
  closeViewModal();
  openEditModal(entry);
}

async function handleDeleteEntry() {
  if (!state.currentEntry) return;

  const entry = state.currentEntry;
  const confirmed = await confirmDialog(`Удалить «${entry.title}»? Это действие необратимо.`);
  if (!confirmed) return;

  try {
    const result = await window.api.deleteEntry(entry.id);
    if (!result.success) throw new Error(result.error);

    state.entries = state.entries.filter(en => en.id !== entry.id);
    closeViewModal();
    renderEntries(elements.searchInput.value);
    showToast('Удалено', 'success');
  } catch (error) {
    showToast(error.message, 'error');
  }
}

// ===== ГЕНЕРАТОР ПАРОЛЕЙ =====
function toggleGenerator() {
  const willOpen = !elements.generatorPanel.classList.contains('is-open');
  elements.generatorPanel.classList.toggle('is-open', willOpen);

  if (willOpen) {
    generatePassword();
  }
}

function updateLengthValue() {
  elements.genLengthValue.textContent = elements.genLength.value;
}

async function generatePassword() {
  if (!state.genTarget) return;

  const options = {
    length: parseInt(elements.genLength.value),
    uppercase: elements.genUppercase.checked,
    lowercase: elements.genLowercase.checked,
    numbers: elements.genNumbers.checked,
    symbols: elements.genSymbols.checked
  };

  const password = await window.api.generatePassword(options);
  const target = state.genTarget;
  target.value = password;
  target.type = 'text';

  // Скрываем пароль обратно через 3 секунды
  setTimeout(() => {
    target.type = 'password';
  }, 3000);
}

// ===== ЗВУКИ =====
const sounds = {
  copy: new Audio('../assets/sounds/copy.mp3'),
  save: new Audio('../assets/sounds/save.mp3')
};

function playSound(name) {
  const audio = sounds[name];
  if (!audio) return;
  audio.currentTime = 0;
  audio.play().catch(() => {});
}

// ===== УТИЛИТЫ =====
const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

// Экранирует и кавычки — значения безопасно вставлять в HTML-атрибуты
function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, ch => HTML_ESCAPES[ch]);
}

function showToast(message, type = 'success') {
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;

  const iconId = type === 'error' ? '#i-alert' : '#i-check';
  toast.innerHTML = `
    <svg class="icon" aria-hidden="true"><use href="${iconId}"/></svg>
    <span>${escapeHtml(message)}</span>
  `;

  elements.toastContainer.appendChild(toast);

  setTimeout(() => {
    toast.classList.add('is-closing');
    toast.addEventListener('animationend', () => toast.remove(), { once: true });
    setTimeout(() => toast.remove(), 400);
  }, 2500);
}

// ===== ЗАПУСК =====
document.addEventListener('DOMContentLoaded', init);
