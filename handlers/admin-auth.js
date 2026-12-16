import crypto from 'crypto';

const COOKIE_NAME = 'digitek_admin_session';
const DEFAULT_TTL_SECONDS = 8 * 60 * 60;

function safeEqual(a, b) {
  const left = Buffer.from(String(a || ''));
  const right = Buffer.from(String(b || ''));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function getCookie(req, name) {
  const cookies = Object.fromEntries(
    (req.headers.cookie || '')
      .split(';')
      .map(part => part.trim().split('='))
      .filter(parts => parts.length >= 2)
      .map(([key, ...value]) => [key, value.join('=')])
  );
  return cookies[name] || '';
}

function sessionSignature(payload, secret) {
  return crypto.createHmac('sha256', secret).update(payload).digest('base64url');
}

function getTtl() {
  const value = Number(process.env.ADMIN_SESSION_TTL_SECONDS);
  if (!Number.isInteger(value) || value < 300 || value > 86400) {
    return DEFAULT_TTL_SECONDS;
  }
  return value;
}

export function isAdminSessionValid(req) {
  const secret = process.env.ADMIN_SESSION_SECRET;
  if (!secret) return false;

  const token = getCookie(req, COOKIE_NAME);
  const parts = token.split('.');
  if (parts.length !== 3) return false;

  const [expiresAt, nonce, signature] = parts;
  if (!/^\d+$/.test(expiresAt) || !nonce || !signature) return false;
  if (Number(expiresAt) <= Math.floor(Date.now() / 1000)) return false;

  const payload = expiresAt + '.' + nonce;
  return safeEqual(signature, sessionSignature(payload, secret));
}

export function requireAdmin(req, res, next) {
  if (!isAdminSessionValid(req)) {
    return res.status(401).json({
      success: false,
      code: 'ADMIN_LOGIN_REQUIRED',
      message: 'Sesi administrator tidak ditemukan atau sudah berakhir.'
    });
  }
  return next();
}

export function requireAdminOrCron(req, res, next) {
  const authorization = req.headers.authorization || '';
  const cronSecret = process.env.CRON_SECRET;
  const isCron = Boolean(
    cronSecret && safeEqual(authorization, 'Bearer ' + cronSecret)
  );

  if (isCron || isAdminSessionValid(req)) return next();

  return res.status(401).json({
    success: false,
    code: 'ADMIN_LOGIN_REQUIRED',
    message: 'Sesi administrator tidak ditemukan atau akses mesin tidak valid.'
  });
}

export function adminLogin(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method not allowed.' });
  }

  const expectedOrigin = req.headers.host;
  const origin = req.headers.origin;
  if (origin && expectedOrigin) {
    try {
      if (new URL(origin).host !== expectedOrigin) {
        return res.status(403).json({ success: false, message: 'Origin tidak diizinkan.' });
      }
    } catch {
      return res.status(403).json({ success: false, message: 'Origin tidak valid.' });
    }
  }

  const { ADMIN_USERNAME, ADMIN_PASSWORD, ADMIN_SESSION_SECRET } = process.env;
  if (!ADMIN_USERNAME || !ADMIN_PASSWORD || !ADMIN_SESSION_SECRET) {
    return res.status(500).json({
      success: false,
      message: 'Konfigurasi login administrator belum lengkap.'
    });
  }

  const { username, password } = req.body || {};
  if (!safeEqual(username, ADMIN_USERNAME) || !safeEqual(password, ADMIN_PASSWORD)) {
    return res.status(401).json({ success: false, message: 'Username atau password salah.' });
  }

  const expiresAt = Math.floor(Date.now() / 1000) + getTtl();
  const nonce = crypto.randomBytes(24).toString('base64url');
  const payload = expiresAt + '.' + nonce;
  const signature = sessionSignature(payload, ADMIN_SESSION_SECRET);
  const token = payload + '.' + signature;

  res.setHeader('Set-Cookie',
    COOKIE_NAME + '=' + token +
    '; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=' + getTtl()
  );

  return res.status(200).json({
    success: true,
    message: 'Login administrator berhasil.',
    expires_at: new Date(expiresAt * 1000).toISOString()
  });
}

export function adminSession(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const authenticated = isAdminSessionValid(req);
  return res.status(200).json({ success: true, authenticated });
}

export function adminLogout(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Set-Cookie',
    COOKIE_NAME + '=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0'
  );
  return res.status(200).json({ success: true, message: 'Logout berhasil.' });
}
