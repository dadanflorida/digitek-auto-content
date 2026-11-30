export default async function controlCenter(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'GET') {
    return res.status(405).json({
      success: false,
      message: 'Method not allowed.'
    });
  }

  const adminSecret = process.env.CC_ADMIN_SECRET;
  const providedSecret = req.headers['x-cc-admin-secret'];

  if (!adminSecret) {
    return res.status(500).json({
      success: false,
      message: 'Control Center security configuration missing.'
    });
  }

  if (!providedSecret || providedSecret !== adminSecret) {
    return res.status(401).json({
      success: false,
      message: 'Unauthorized.'
    });
  }

  return res.status(200).json({
    success: true,
    module: 'DIGITEK CONTROL CENTER',
    message: 'Control Center API secured and active.'
  });
}
