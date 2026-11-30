import controlCenterAuth from './control-center-auth.js';
import { createClient } from '@supabase/supabase-js';

export default async function controlCenterRouting(req, res) {
  controlCenterAuth(req, res, async () => {
    res.setHeader('Cache-Control', 'no-store');

    try {
      const supabase = createClient(
        process.env.SUPABASE_URL,
        process.env.SUPABASE_SERVICE_ROLE_KEY
      );

      // GET: membaca routing
      if (req.method === 'GET') {
        const { data, error } = await supabase
          .from('cc_routing')
          .select('*')
          .order('created_at', { ascending: false });

        if (error) throw error;

        return res.status(200).json({
          success: true,
          total: data.length,
          routing: data
        });
      }

      return res.status(405).json({
        success: false,
        message: 'Method not allowed.'
      });

    } catch (error) {
      console.error('CC ROUTING ERROR:', error);

      return res.status(500).json({
        success: false,
        message: error.message || 'Terjadi kesalahan server.'
      });
    }
  });
}
