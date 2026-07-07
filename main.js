const { app, BrowserWindow, ipcMain, nativeTheme } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

// Путь к зашифрованному хранилищу
const DATA_DIR = path.join(app.getPath('userData'), 'data');
const VAULT_PATH = path.join(DATA_DIR, 'vault.enc');
const FAVICON_DIR = path.join(DATA_DIR, 'favicons');
const FAVICON_TTL_MS = 7 * 24 * 60 * 60 * 1000;

// Настройки шифрования
const ALGORITHM = 'aes-256-gcm';
const PBKDF2_ITERATIONS = 100000;
const KEY_LENGTH = 32;
const SALT_LENGTH = 32;
const IV_LENGTH = 16;
const AUTH_TAG_LENGTH = 16;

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
    app.dock.setIcon(iconPath);
  }
  return iconPath;
}

function createWindow() {
  const iconPath = getAppIconPath();

  mainWindow = new BrowserWindow({
    width: 900,
    height: 700,
    minWidth: 600,
    minHeight: 500,
    icon: iconPath,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    },
    titleBarStyle: 'hiddenInset',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#101014' : '#f6f6f8'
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
 * @returns {Buffer} - Производный ключ
 */
function deriveKey(password, salt) {
  return crypto.pbkdf2Sync(password, salt, PBKDF2_ITERATIONS, KEY_LENGTH, 'sha512');
}

/**
 * Шифрование данных
 * @param {object} data - Данные для шифрования
 * @param {Buffer} key - Ключ шифрования
 * @returns {Buffer} - Зашифрованные данные
 */
function encrypt(data, key) {
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  
  const jsonData = JSON.stringify(data);
  const encrypted = Buffer.concat([cipher.update(jsonData, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  
  // Формат: IV (16) + AuthTag (16) + EncryptedData
  return Buffer.concat([iv, authTag, encrypted]);
}

/**
 * Дешифрование данных
 * @param {Buffer} encryptedData - Зашифрованные данные
 * @param {Buffer} key - Ключ шифрования
 * @returns {object|null} - Расшифрованные данные или null при ошибке
 */
function decrypt(encryptedData, key) {
  try {
    const iv = encryptedData.subarray(0, IV_LENGTH);
    const authTag = encryptedData.subarray(IV_LENGTH, IV_LENGTH + AUTH_TAG_LENGTH);
    const encrypted = encryptedData.subarray(IV_LENGTH + AUTH_TAG_LENGTH);
    
    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(authTag);
    
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    return JSON.parse(decrypted.toString('utf8'));
  } catch {
    return null;
  }
}

/**
 * Сохранение хранилища на диск
 * @param {object} vault - Данные хранилища
 */
function saveVault(vault) {
  const encrypted = encrypt(vault, derivedKey);
  // Формат файла: Salt (32) + EncryptedData
  const fileData = Buffer.concat([currentSalt, encrypted]);
  fs.writeFileSync(VAULT_PATH, fileData);
}

/**
 * Загрузка хранилища с диска
 * @returns {object|null} - Данные хранилища или null
 */
function loadVault() {
  if (!fs.existsSync(VAULT_PATH)) {
    return null;
  }
  
  const fileData = fs.readFileSync(VAULT_PATH);
  currentSalt = fileData.subarray(0, SALT_LENGTH);
  const encryptedData = fileData.subarray(SALT_LENGTH);
  
  return { salt: currentSalt, encryptedData };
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
    
    derivedKey = deriveKey(masterPassword, loaded.salt);
    const vault = decrypt(loaded.encryptedData, derivedKey);
    
    if (!vault) {
      derivedKey = null;
      return { success: false, error: 'Неверный пароль' };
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
  
  const vault = decrypt(loaded.encryptedData, derivedKey);
  return { success: true, data: vault.entries };
});

// Добавление записи
ipcMain.handle('vault:addEntry', (_, entry) => {
  if (!derivedKey) {
    return { success: false, error: 'Хранилище заблокировано' };
  }
  
  const loaded = loadVault();
  const vault = decrypt(loaded.encryptedData, derivedKey);
  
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
  const vault = decrypt(loaded.encryptedData, derivedKey);
  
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
  const vault = decrypt(loaded.encryptedData, derivedKey);
  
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

// Генерация пароля
ipcMain.handle('password:generate', (_, options = {}) => {
  const {
    length = 16,
    uppercase = true,
    lowercase = true,
    numbers = true,
    symbols = true
  } = options;
  
  let charset = '';
  if (uppercase) charset += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  if (lowercase) charset += 'abcdefghijklmnopqrstuvwxyz';
  if (numbers) charset += '0123456789';
  if (symbols) charset += '!@#$%^&*()_+-=[]{}|;:,.<>?';
  
  if (!charset) {
    charset = 'abcdefghijklmnopqrstuvwxyz';
  }
  
  let password = '';
  const randomBytes = crypto.randomBytes(length);
  for (let i = 0; i < length; i++) {
    password += charset[randomBytes[i] % charset.length];
  }
  
  return password;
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

