import controlCenterAuth from './control-center-auth.js';
import { createClient } from '@supabase/supabase-js';

export default async function controlCenterServices(req, res) {
  controlCenterAuth(req, res, async () => {
    res.setHeader('Cache-Control', 'no-store');

    if (req.method !== 'GET') {
      return res.status(405).json({
        success: false,
        message: 'Method not allowed.'
      });
    }

    try {
      const supabase = createClient(
        process.env.SUPABASE_URL,
        process.env.SUPABASE_SERVICE_ROLE_KEY
      );

      const { data, error } = await supabase
        .from('cc_services')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) {
        throw error;
      }

      return res.status(200).json({
        success: true,
        total: data.length,
        services: data
      });

    } catch (error) {
      return res.status(500).json({
        success: false,
        message: 'Gagal membaca data layanan.'
      });
    }
  });
        }
