import crypto from 'crypto';

export default function controlCenterAuth(req, res, next) {
  res.setHeader('Cache-Control', 'no-store');

  const sessionSecret = process.env.CC_SESSION_SECRET;

  if (!sessionSecret) {
    return res.status(500).json({
      success: false,
      message: 'Security configuration missing.'
    });
  }

  const cookieHeader = req.headers.cookie || '';

  const cookies = Object.fromEntries(
    cookieHeader
      .split(';')
      .map(cookie => cookie.trim().split(/=(.*)/s))
      .map(([key, value]) => [key, value || ''])
  );

  const token = cookies.cc_session;

  if (!token) {
    return res.status(401).json({
      success: false,
      message: 'Unauthorized.'
    });
  }

  const parts = token.split('.');

  if (parts.length !== 2) {
    return res.status(401).json({
      success: false,
      message: 'Invalid session.'
    });
  }

  const [payload, signature] = parts;

  const expectedSignature = crypto
    .createHmac('sha256', sessionSecret)
    .update(payload)
    .digest('base64url');

  const a = Buffer.from(signature);
  const b = Buffer.from(expectedSignature);

  if (
    a.length !== b.length ||
    !crypto.timingSafeEqual(a, b)
  ) {
    return res.status(401).json({
      success: false,
      message: 'Invalid session.'
    });
  }

  let session;

  try {
    session = JSON.parse(
      Buffer.from(payload, 'base64url').toString()
    );
  } catch {
    return res.status(401).json({
      success: false,
      message: 'Invalid session.'
    });
  }

  if (!session.exp || session.exp <= Math.floor(Date.now() / 1000)) {
    return res.status(401).json({
      success: false,
      message: 'Session expired.'
    });
  }

  return next();
}
