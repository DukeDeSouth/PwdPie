const { app, BrowserWindow, ipcMain, nativeTheme, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

// Путь к зашифрованному хранилищу
const DATA_DIR = path.join(app.getPath('userData'), 'data');
const VAULT_PATH = path.join(DATA_DIR, 'vault.enc');
const VAULT_TMP_PATH = `${VAULT_PATH}.tmp`;
const VAULT_BACKUP_PATH = `${VAULT_PATH}.bak`;
const FAVICON_DIR = path.join(DATA_DIR, 'favicons');
const FAVICON_TTL_MS = 7 * 24 * 60 * 60 * 1000;

// Настройки шифрования
const ALGORITHM = 'aes-256-gcm';
const PBKDF2_ITERATIONS = 600000;        // OWASP 2025+ для PBKDF2-SHA512
const LEGACY_PBKDF2_ITERATIONS = 100000; // vault v1 (без заголовка)
const KEY_LENGTH = 32;
const SALT_LENGTH = 32;
const IV_LENGTH = 16;
const AUTH_TAG_LENGTH = 16;

// Формат файла v2: magic (6) + version (1) + iterations (4, UInt32BE) + salt (32) + payload.
// Итерации в заголовке позволяют повышать их без смены формата.
// Заголовок аутентифицируется через AAD — подмена детектируется при расшифровке.
const VAULT_MAGIC = Buffer.from('PWDPIE', 'ascii');
const VAULT_VERSION = 2;
const HEADER_LENGTH = VAULT_MAGIC.length + 1 + 4;

let mainWindow;
let derivedKey = null;
let currentSalt = null;

if (process.platform === 'darwin') {
  app.setName('PwdPie');
}

function getAppIconPath() {
  if (process.platform === 'darwin') {
    return path.join(__dirname, 'assets', 'icon.icns');
  }
  if (process.platform === 'win32') {
    return path.join(__dirname, 'assets', 'icon.ico');
  }
  return path.join(__dirname, 'assets', 'icon.png');
}

function applyAppBranding() {
  const iconPath = getAppIconPath();
  if (process.platform === 'darwin' && app.dock) {
    // dock.setIcon принимает только PNG, .icns не поддерживается
    app.dock.setIcon(path.join(__dirname, 'assets', 'icon.png'));
  }
  return iconPath;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 900,
    height: 700,
    minWidth: 600,
    minHeight: 500,
    // На macOS иконка окна берётся из .app-бандла; .icns сюда передавать нельзя
    icon: process.platform === 'darwin' ? undefined : getAppIconPath(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    },
    titleBarStyle: 'hiddenInset',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#101014' : '#f6f6f8'
  });

  // Внешние ссылки — только в системном браузере, никаких новых окон Electron
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    event.preventDefault();
    if (/^https?:/i.test(url)) {
      shell.openExternal(url);
    }
  });

  mainWindow.loadFile('src/index.html');
}

app.whenReady().then(() => {
  applyAppBranding();

  // Создаём директорию для данных
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  
  createWindow();
});

app.on('window-all-closed', () => {
  derivedKey = null;
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

// ===== КРИПТОГРАФИЯ =====

/**
 * Деривация ключа из мастер-пароля
 * @param {string} password - Мастер-пароль
 * @param {Buffer} salt - Соль
 * @param {number} iterations - Число итераций PBKDF2
 * @returns {Buffer} - Производный ключ
 */
function deriveKey(password, salt, iterations = PBKDF2_ITERATIONS) {
  return crypto.pbkdf2Sync(password, salt, iterations, KEY_LENGTH, 'sha512');
}

function buildHeader(iterations) {
  const header = Buffer.alloc(HEADER_LENGTH);
  VAULT_MAGIC.copy(header, 0);
  header.writeUInt8(VAULT_VERSION, VAULT_MAGIC.length);
  header.writeUInt32BE(iterations, VAULT_MAGIC.length + 1);
  return header;
}

/**
 * Шифрование данных
 * @param {object} data - Данные для шифрования
 * @param {Buffer} key - Ключ шифрования
 * @param {Buffer|null} aad - Аутентифицируемый заголовок (v2)
 * @returns {Buffer} - IV (16) + AuthTag (16) + EncryptedData
 */
function encrypt(data, key, aad = null) {
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  if (aad) cipher.setAAD(aad);

  const jsonData = JSON.stringify(data);
  const encrypted = Buffer.concat([cipher.update(jsonData, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return Buffer.concat([iv, authTag, encrypted]);
}

/**
 * Дешифрование данных
 * @param {Buffer} encryptedData - Зашифрованные данные
 * @param {Buffer} key - Ключ шифрования
 * @param {Buffer|null} aad - Аутентифицируемый заголовок (v2)
 * @returns {object|null} - Расшифрованные данные или null при ошибке
 */
function decrypt(encryptedData, key, aad = null) {
  try {
    const iv = encryptedData.subarray(0, IV_LENGTH);
    const authTag = encryptedData.subarray(IV_LENGTH, IV_LENGTH + AUTH_TAG_LENGTH);
    const encrypted = encryptedData.subarray(IV_LENGTH + AUTH_TAG_LENGTH);

    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
    if (aad) decipher.setAAD(aad);
    decipher.setAuthTag(authTag);

    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    return JSON.parse(decrypted.toString('utf8'));
  } catch {
    return null;
  }
}

/**
 * Сохранение хранилища на диск (всегда в формате v2, атомарно).
 * write → fsync → rename: сбой в любой точке оставляет либо старый файл,
 * либо новый целиком — частичная запись невозможна. Предыдущая версия
 * сохраняется в vault.enc.bak.
 * @param {object} vault - Данные хранилища
 */
function saveVault(vault) {
  const header = buildHeader(PBKDF2_ITERATIONS);
  const encrypted = encrypt(vault, derivedKey, header);
  const fileData = Buffer.concat([header, currentSalt, encrypted]);

  const fd = fs.openSync(VAULT_TMP_PATH, 'w');
  try {
    fs.writeSync(fd, fileData);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }

  if (fs.existsSync(VAULT_PATH)) {
    fs.copyFileSync(VAULT_PATH, VAULT_BACKUP_PATH);
  }
  fs.renameSync(VAULT_TMP_PATH, VAULT_PATH);
}

/**
 * Загрузка хранилища с диска. Понимает v2 (с заголовком) и legacy v1
 * (голый salt + payload, PBKDF2 100k).
 * @returns {{salt: Buffer, encryptedData: Buffer, iterations: number, header: Buffer|null, legacy: boolean}|null}
 */
function loadVault() {
  if (!fs.existsSync(VAULT_PATH)) {
    return null;
  }

  const fileData = fs.readFileSync(VAULT_PATH);

  if (fileData.subarray(0, VAULT_MAGIC.length).equals(VAULT_MAGIC)) {
    const header = fileData.subarray(0, HEADER_LENGTH);
    const iterations = header.readUInt32BE(VAULT_MAGIC.length + 1);
    currentSalt = fileData.subarray(HEADER_LENGTH, HEADER_LENGTH + SALT_LENGTH);
    return {
      salt: currentSalt,
      encryptedData: fileData.subarray(HEADER_LENGTH + SALT_LENGTH),
      iterations,
      header,
      legacy: false
    };
  }

  // Legacy v1: файл начинается сразу с соли
  currentSalt = fileData.subarray(0, SALT_LENGTH);
  return {
    salt: currentSalt,
    encryptedData: fileData.subarray(SALT_LENGTH),
    iterations: LEGACY_PBKDF2_ITERATIONS,
    header: null,
    legacy: true
  };
}

/**
 * Расшифровка загруженного хранилища текущим ключом
 */
function decryptLoaded(loaded) {
  return decrypt(loaded.encryptedData, derivedKey, loaded.header);
}

// ===== IPC HANDLERS =====

// Проверка существует ли хранилище
ipcMain.handle('vault:exists', () => {
  return fs.existsSync(VAULT_PATH);
});

// Создание нового хранилища
ipcMain.handle('vault:create', (_, masterPassword) => {
  try {
    currentSalt = crypto.randomBytes(SALT_LENGTH);
    derivedKey = deriveKey(masterPassword, currentSalt);
    
    const initialVault = {
      version: 1,
      created: Date.now(),
      entries: []
    };
    
    saveVault(initialVault);
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// Разблокировка хранилища
ipcMain.handle('vault:unlock', (_, masterPassword) => {
  try {
    const loaded = loadVault();
    if (!loaded) {
      return { success: false, error: 'Хранилище не найдено' };
    }

    derivedKey = deriveKey(masterPassword, loaded.salt, loaded.iterations);
    const vault = decryptLoaded(loaded);

    if (!vault) {
      derivedKey = null;
      return { success: false, error: 'Неверный пароль' };
    }

    // Апгрейд KDF: legacy-файл или устаревшее число итераций → пересохранить в v2.
    // Ключ пере-деривируется с текущими параметрами; данные не меняются.
    if (loaded.legacy || loaded.iterations < PBKDF2_ITERATIONS) {
      derivedKey = deriveKey(masterPassword, loaded.salt, PBKDF2_ITERATIONS);
      saveVault(vault);
    }

    return { success: true, data: vault };
  } catch (error) {
    derivedKey = null;
    return { success: false, error: error.message };
  }
});

// Блокировка хранилища
ipcMain.handle('vault:lock', () => {
  derivedKey = null;
  return { success: true };
});

// Получение всех записей
ipcMain.handle('vault:getEntries', () => {
  if (!derivedKey) {
    return { success: false, error: 'Хранилище заблокировано' };
  }
  
  const loaded = loadVault();
  if (!loaded) {
    return { success: false, error: 'Хранилище не найдено' };
  }

  const vault = decryptLoaded(loaded);
  return { success: true, data: vault.entries };
});

// Добавление записи
ipcMain.handle('vault:addEntry', (_, entry) => {
  if (!derivedKey) {
    return { success: false, error: 'Хранилище заблокировано' };
  }
  
  const loaded = loadVault();
  const vault = decryptLoaded(loaded);

  const newEntry = {
    id: crypto.randomUUID(),
    ...entry,
    created: Date.now(),
    updated: Date.now()
  };
  
  vault.entries.push(newEntry);
  saveVault(vault);
  
  return { success: true, data: newEntry };
});

// Обновление записи
ipcMain.handle('vault:updateEntry', (_, id, updates) => {
  if (!derivedKey) {
    return { success: false, error: 'Хранилище заблокировано' };
  }
  
  const loaded = loadVault();
  const vault = decryptLoaded(loaded);

  const index = vault.entries.findIndex(e => e.id === id);
  if (index === -1) {
    return { success: false, error: 'Запись не найдена' };
  }
  
  vault.entries[index] = {
    ...vault.entries[index],
    ...updates,
    updated: Date.now()
  };
  
  saveVault(vault);
  return { success: true, data: vault.entries[index] };
});

// Удаление записи
ipcMain.handle('vault:deleteEntry', (_, id) => {
  if (!derivedKey) {
    return { success: false, error: 'Хранилище заблокировано' };
  }
  
  const loaded = loadVault();
  const vault = decryptLoaded(loaded);

  vault.entries = vault.entries.filter(e => e.id !== id);
  saveVault(vault);
  
  return { success: true };
});

// Тема оформления
ipcMain.handle('theme:set', (_, mode) => {
  nativeTheme.themeSource = ['light', 'dark'].includes(mode) ? mode : 'system';
  const bg = nativeTheme.shouldUseDarkColors ? '#101014' : '#f6f6f8';
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setBackgroundColor(bg);
  }
  return { success: true };
});

// Генерация пароля.
// crypto.randomInt — равномерное распределение (rejection sampling внутри),
// без modulo bias. Каждый выбранный класс символов гарантированно представлен.
ipcMain.handle('password:generate', (_, options = {}) => {
  const {
    length = 16,
    uppercase = true,
    lowercase = true,
    numbers = true,
    symbols = true
  } = options;

  const CLASSES = {
    uppercase: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
    lowercase: 'abcdefghijklmnopqrstuvwxyz',
    numbers: '0123456789',
    symbols: '!@#$%^&*()_+-=[]{}|;:,.<>?'
  };

  const selected = Object.entries({ uppercase, lowercase, numbers, symbols })
    .filter(([, on]) => on)
    .map(([name]) => CLASSES[name]);

  if (!selected.length) {
    selected.push(CLASSES.lowercase);
  }

  const charset = selected.join('');
  const len = Math.min(Math.max(parseInt(length, 10) || 16, selected.length), 128);

  // По одному символу из каждого класса, остальное — из общего набора
  const chars = selected.map(cls => cls[crypto.randomInt(cls.length)]);
  while (chars.length < len) {
    chars.push(charset[crypto.randomInt(charset.length)]);
  }

  // Перемешивание Фишера–Йетса, чтобы гарантированные символы не стояли в начале
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }

  return chars.join('');
});

// ===== FAVICON СЕРВИСОВ =====

function isValidFaviconDomain(domain) {
  return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i.test(domain);
}

function faviconDataUrl(buf, contentType) {
  const mime = (contentType || '').split(';')[0].trim()
    || (buf[0] === 0x89 && buf[1] === 0x50 ? 'image/png' : 'image/x-icon');
  return `data:${mime};base64,${buf.toString('base64')}`;
}

async function fetchFaviconFromNetwork(domain) {
  const sources = [
    `https://icons.duckduckgo.com/ip3/${domain}.ico`,
    `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`
  ];

  for (const url of sources) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
      if (!res.ok) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 32) continue;
      return { buf, contentType: res.headers.get('content-type') };
    } catch {
      // пробуем следующий источник
    }
  }
  return null;
}

ipcMain.handle('favicon:get', async (_, domain) => {
  if (!domain || typeof domain !== 'string') {
    return { success: false };
  }

  const normalized = domain.toLowerCase().replace(/^www\./, '');
  if (!isValidFaviconDomain(normalized)) {
    return { success: false };
  }

  const cachePath = path.join(FAVICON_DIR, `${normalized.replace(/[^a-z0-9.-]/g, '_')}.bin`);

  try {
    if (fs.existsSync(cachePath)) {
      const stat = fs.statSync(cachePath);
      if (Date.now() - stat.mtimeMs < FAVICON_TTL_MS) {
        const buf = fs.readFileSync(cachePath);
        return { success: true, dataUrl: faviconDataUrl(buf) };
      }
    }

    const fetched = await fetchFaviconFromNetwork(normalized);
    if (!fetched) return { success: false };

    if (!fs.existsSync(FAVICON_DIR)) {
      fs.mkdirSync(FAVICON_DIR, { recursive: true });
    }
    fs.writeFileSync(cachePath, fetched.buf);

    return { success: true, dataUrl: faviconDataUrl(fetched.buf, fetched.contentType) };
  } catch {
    return { success: false };
  }
});

