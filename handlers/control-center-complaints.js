import controlCenterAuth from './control-center-auth.js';
import { writeControlCenterLog } from './control-center-log.js';

export default async function controlCenterComplaints(req, res) {
  return controlCenterAuth(req, res, async () => {
    res.setHeader('Cache-Control', 'no-store');

    if (!['GET', 'POST'].includes(req.method)) {
      return res.status(405).json({
        success: false,
        message: 'Method not allowed.'
      });
    }

    const baseUrl = String(process.env.DIGITEK_STORE_API_URL || '').replace(/\/$/, '');
    const secret = process.env.DIGITEK_STORE_COMPLAINT_SECRET;

    if (!baseUrl || !secret) {
      return res.status(500).json({
        success: false,
        message: 'Konfigurasi koneksi Pengaduan Digitek Store belum lengkap.'
      });
    }

    try {
      const url = new URL('/api/control-center/complaints', baseUrl);
      const options = {
        method: req.method,
        headers: {
          Authorization: `Bearer ${secret}`,
          Accept: 'application/json'
        },
        cache: 'no-store'
      };

      if (req.method === 'GET') {
        const status = String(req.query.status || 'ALL').trim();
        const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 100));
        url.searchParams.set('status', status);
        url.searchParams.set('limit', String(limit));
      } else {
        options.headers['Content-Type'] = 'application/json';
        options.body = JSON.stringify({
          complaint_number: req.body?.complaint_number,
          status: req.body?.status,
          admin_note: req.body?.admin_note
        });
      }

      const upstream = await fetch(url, options);
      const payload = await upstream.json().catch(() => ({}));

      if (!upstream.ok || !payload.success) {
        return res.status(upstream.status || 502).json({
          success: false,
          message: payload.message || 'Koneksi ke Digitek Store gagal.'
        });
      }

      if (req.method === 'POST') {
        const log = await writeControlCenterLog({
          action: 'update',
          module: 'complaint_refund',
          description: `Status pengaduan ${req.body?.complaint_number || ''} diperbarui menjadi ${req.body?.status || ''}.`,
          metadata: {
            complaint_number: req.body?.complaint_number || null,
            status: req.body?.status || null,
            source: 'DIGITEK_STORE'
          }
        });

        return res.status(200).json({
          ...payload,
          log_saved: log.success,
          log_error: log.error
        });
      }

      return res.status(200).json(payload);

    } catch (error) {
      console.error('CC COMPLAINTS ERROR:', error);
      return res.status(502).json({
        success: false,
        message: 'Tidak dapat menghubungi layanan Pengaduan Digitek Store.'
      });
    }
  });
}
