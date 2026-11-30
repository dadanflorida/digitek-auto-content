import controlCenterAuth from './control-center-auth.js';

export default async function controlCenter(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'GET') {
    return res.status(405).json({
      success: false,
      message: 'Method not allowed.'
    });
  }

  return controlCenterAuth(req, res, () => {
    return res.status(200).json({
      success: true,
      module: 'DIGITEK CONTROL CENTER',
      message: 'Admin session verified.'
    });
  });
}
