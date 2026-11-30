import crypto from 'crypto';

function safeEqual(a, b) {
  const bufferA = Buffer.from(a);
  const bufferB = Buffer.from(b);

  if (bufferA.length !== bufferB.length) {
    return false;
  }

  return crypto.timingSafeEqual(bufferA, bufferB);
}

function createSession() {
  const expires = Math.floor(Date.now() / 1000) + (8 * 60 * 60);

  const payload = Buffer.from(
    JSON.stringify({ exp: expires })
  ).toString('base64url');

  const signature = crypto
    .createHmac('sha256', process.env.CC_SESSION_SECRET)
    .update(payload)
    .digest('base64url');

  return `${payload}.${signature}`;
}

export default async function controlCenterLogin(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    return res.status(405).json({
      success: false,
      message: 'Method not allowed.'
    });
  }

  const adminSecret = process.env.CC_ADMIN_SECRET;
  const sessionSecret = process.env.CC_SESSION_SECRET;

  if (!adminSecret || !sessionSecret) {
    return res.status(500).json({
      success: false,
      message: 'Security configuration missing.'
    });
  }

  const password = req.body?.password;

  if (
    typeof password !== 'string' ||
    !safeEqual(password, adminSecret)
  ) {
    return res.status(401).json({
      success: false,
      message: 'Login gagal.'
    });
  }

  const token = createSession();

  res.setHeader(
    'Set-Cookie',
    `cc_session=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=28800`
  );

  return res.status(200).json({
    success: true,
    message: 'Login berhasil.'
  });
      }
