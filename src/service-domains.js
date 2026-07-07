/**
 * Определение домена сервиса для favicon-иконки записи.
 * Загружается до renderer.js; функции в глобальной области.
 */
(function () {
  const JUNK = new Set(['-', '–', '—', '?', 'n/a', 'none', 'null']);

  const BRAND_ALIASES = {
    gmail: 'gmail.com',
    google: 'google.com',
    github: 'github.com',
    gitlab: 'gitlab.com',
    bitbucket: 'bitbucket.org',
    discord: 'discord.com',
    telegram: 'telegram.org',
    whatsapp: 'whatsapp.com',
    signal: 'signal.org',
    twitter: 'x.com',
    x: 'x.com',
    facebook: 'facebook.com',
    meta: 'meta.com',
    instagram: 'instagram.com',
    linkedin: 'linkedin.com',
    microsoft: 'microsoft.com',
    outlook: 'outlook.com',
    hotmail: 'hotmail.com',
    live: 'live.com',
    yahoo: 'yahoo.com',
    apple: 'apple.com',
    icloud: 'icloud.com',
    amazon: 'amazon.com',
    aws: 'aws.amazon.com',
    openai: 'openai.com',
    anthropic: 'anthropic.com',
    stripe: 'stripe.com',
    paypal: 'paypal.com',
    netflix: 'netflix.com',
    spotify: 'spotify.com',
    reddit: 'reddit.com',
    slack: 'slack.com',
    notion: 'notion.so',
    figma: 'figma.com',
    vercel: 'vercel.com',
    netlify: 'netlify.com',
    cloudflare: 'cloudflare.com',
    digitalocean: 'digitalocean.com',
    hetzner: 'hetzner.com',
    vultr: 'vultr.com',
    linode: 'linode.com',
    ton: 'ton.org',
    brave: 'brave.com',
    chrome: 'google.com',
    firefox: 'mozilla.org',
    binance: 'binance.com',
    coinbase: 'coinbase.com',
    metamask: 'metamask.io',
    ethereum: 'ethereum.org',
    postgres: 'postgresql.org',
    postgresql: 'postgresql.org',
    mysql: 'mysql.com',
    mariadb: 'mariadb.org',
    mongodb: 'mongodb.com',
    redis: 'redis.io',
    docker: 'docker.com',
    kubernetes: 'kubernetes.io',
    jira: 'atlassian.com',
    confluence: 'atlassian.com',
    trello: 'trello.com',
    zoom: 'zoom.us',
    dropbox: 'dropbox.com',
    drive: 'drive.google.com',
    onedrive: 'onedrive.com',
    proton: 'proton.me',
    protonmail: 'proton.me',
    bitwarden: 'bitwarden.com',
    lastpass: 'lastpass.com',
    keeper: 'keepersecurity.com',
    steam: 'steampowered.com',
    epic: 'epicgames.com',
    twitch: 'twitch.tv',
    youtube: 'youtube.com',
    vk: 'vk.com',
    ok: 'ok.ru',
    mailru: 'mail.ru',
    yandex: 'yandex.ru'
  };

  function clean(v) {
    if (v == null) return '';
    const s = String(v).trim();
    if (!s || JUNK.has(s.toLowerCase())) return '';
    return s;
  }

  function normalizeHost(host) {
    if (!host) return null;
    const h = host.toLowerCase().replace(/^www\./, '').split(':')[0];
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) return null;
    if (!h.includes('.')) return null;
    return h;
  }

  function resolveAlias(text) {
    if (!text) return null;
    const lower = text.toLowerCase();
    const compact = lower.replace(/[^a-z0-9а-яё]+/gi, '');
    if (BRAND_ALIASES[compact]) return BRAND_ALIASES[compact];

    const words = lower.split(/[\s._\-/\\|+]+/).filter(Boolean);
    for (const word of words) {
      if (BRAND_ALIASES[word]) return BRAND_ALIASES[word];
    }
    return null;
  }

  function hostFromInput(input) {
    const raw = clean(input);
    if (!raw) return null;

    if (raw.includes('@') && !raw.includes(' ')) {
      return normalizeHost(raw.split('@').pop());
    }

    let candidate = raw;
    if (!/^https?:\/\//i.test(candidate) && (candidate.includes('.') || candidate.includes('/'))) {
      candidate = `https://${candidate}`;
    }

    if (/^https?:\/\//i.test(candidate)) {
      try {
        return normalizeHost(new URL(candidate).hostname);
      } catch {
        return null;
      }
    }

    return resolveAlias(raw);
  }

  function entryType(entry) {
    const known = ['login', 'api_key', 'server', 'database', 'wallet', 'note'];
    return known.includes(entry.type) ? entry.type : 'login';
  }

  /**
   * @param {object} entry
   * @returns {string|null} домен для favicon
   */
  function extractServiceDomain(entry) {
    const type = entryType(entry);
    const sources = [];

    if (type === 'login') {
      sources.push(entry.url, entry.username);
    } else if (type === 'api_key') {
      sources.push(entry.url, entry.service);
    } else if (type === 'server' || type === 'database') {
      sources.push(entry.host);
    } else if (type === 'wallet') {
      sources.push(entry.network, entry.address);
    }

    for (const src of sources) {
      const host = hostFromInput(src);
      if (host) return host;
      const alias = resolveAlias(src);
      if (alias) return alias;
    }

    if (entry.title) {
      const fromTitle = resolveAlias(entry.title);
      if (fromTitle) return fromTitle;

      const urlInTitle = entry.title.match(/https?:\/\/[^\s]+/i);
      if (urlInTitle) {
        const host = hostFromInput(urlInTitle[0]);
        if (host) return host;
      }

      const domainInTitle = entry.title.match(/(?:[a-z0-9-]+\.)+[a-z]{2,}/i);
      if (domainInTitle) {
        const host = normalizeHost(domainInTitle[0]);
        if (host) return host;
      }
    }

    return null;
  }

  function isValidFaviconDomain(domain) {
    if (!domain || typeof domain !== 'string') return false;
    return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i.test(domain);
  }

  window.extractServiceDomain = extractServiceDomain;
  window.isValidFaviconDomain = isValidFaviconDomain;
})();
