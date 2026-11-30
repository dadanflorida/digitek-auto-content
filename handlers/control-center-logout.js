export default async function controlCenterLogout(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    return res.status(405).json({
      success: false,
      message: 'Method not allowed.'
    });
  }

  res.setHeader(
    'Set-Cookie',
    'cc_session=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0'
  );

  return res.status(200).json({
    success: true,
    message: 'Logout berhasil.'
  });
}
