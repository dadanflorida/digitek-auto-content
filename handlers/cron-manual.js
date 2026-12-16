export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    return res.status(405).json({
      success: false,
      message: 'Method not allowed'
    });
  }
if (!process.env.CRON_SECRET) {
    return res.status(500).json({
      success: false,
      message: 'CRON_SECRET belum tersedia.'
    });
  }

  const cronRequest = {
    method: 'GET',
    manualRun: true,
    headers: {
      authorization: `Bearer ${process.env.CRON_SECRET}`
    }
  };

  const cron = (await import('./cron.js')).default;

  return cron(cronRequest, res);
}
