import controlCenterAuth from './control-center-auth.js';

export default function controlCenterMonitor(req, res) {
  controlCenterAuth(req, res, () => {
    res.setHeader('Cache-Control', 'no-store');

    const memory = process.memoryUsage();

    res.json({
      success: true,
      server: {
        status: 'ONLINE',
        application: 'DIGITEK AUTO CONTENT ENGINE',
        environment: process.env.NODE_ENV || 'unknown',
        nodeVersion: process.version,
        platform: process.platform,
        uptime: process.uptime(),
        memory: {
          rss: Math.round(memory.rss / 1024 / 1024),
          heapUsed: Math.round(memory.heapUsed / 1024 / 1024),
          heapTotal: Math.round(memory.heapTotal / 1024 / 1024)
        },
        checkedAt: new Date().toISOString()
      }
    });
  });
}
