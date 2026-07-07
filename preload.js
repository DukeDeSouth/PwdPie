const { contextBridge, ipcRenderer } = require('electron');

/**
 * API для взаимодействия с хранилищем паролей
 * Все методы асинхронные и возвращают Promise
 */
contextBridge.exposeInMainWorld('api', {
  // ===== ХРАНИЛИЩЕ =====
  
  /**
   * Проверка существования хранилища
   * @returns {Promise<boolean>}
   */
  vaultExists: () => ipcRenderer.invoke('vault:exists'),
  
  /**
   * Создание нового хранилища
   * @param {string} masterPassword - Мастер-пароль
   * @returns {Promise<{success: boolean, error?: string}>}
   */
  vaultCreate: (masterPassword) => ipcRenderer.invoke('vault:create', masterPassword),
  
  /**
   * Разблокировка хранилища
   * @param {string} masterPassword - Мастер-пароль
   * @returns {Promise<{success: boolean, data?: object, error?: string}>}
   */
  vaultUnlock: (masterPassword) => ipcRenderer.invoke('vault:unlock', masterPassword),
  
  /**
   * Блокировка хранилища
   * @returns {Promise<{success: boolean}>}
   */
  vaultLock: () => ipcRenderer.invoke('vault:lock'),
  
  /**
   * Получение всех записей
   * @returns {Promise<{success: boolean, data?: Array, error?: string}>}
   */
  getEntries: () => ipcRenderer.invoke('vault:getEntries'),
  
  /**
   * Добавление новой записи
   * @param {object} entry - Данные записи {title, username, password, url, notes}
   * @returns {Promise<{success: boolean, data?: object, error?: string}>}
   */
  addEntry: (entry) => ipcRenderer.invoke('vault:addEntry', entry),
  
  /**
   * Обновление записи
   * @param {string} id - ID записи
   * @param {object} updates - Обновлённые данные
   * @returns {Promise<{success: boolean, data?: object, error?: string}>}
   */
  updateEntry: (id, updates) => ipcRenderer.invoke('vault:updateEntry', id, updates),
  
  /**
   * Удаление записи
   * @param {string} id - ID записи
   * @returns {Promise<{success: boolean, error?: string}>}
   */
  deleteEntry: (id) => ipcRenderer.invoke('vault:deleteEntry', id),
  
  // ===== ГЕНЕРАТОР ПАРОЛЕЙ =====
  
  /**
   * Генерация пароля
   * @param {object} options - Опции {length, uppercase, lowercase, numbers, symbols}
   * @returns {Promise<string>}
   */
  generatePassword: (options) => ipcRenderer.invoke('password:generate', options),

  // ===== ТЕМА =====

  /**
   * Установка темы оформления окна
   * @param {'auto'|'light'|'dark'} mode
   * @returns {Promise<{success: boolean}>}
   */
  setTheme: (mode) => ipcRenderer.invoke('theme:set', mode),

  /**
   * Favicon сервиса по домену (кэш в main process)
   * @param {string} domain
   * @returns {Promise<{success: boolean, dataUrl?: string}>}
   */
  getFavicon: (domain) => ipcRenderer.invoke('favicon:get', domain)
});

