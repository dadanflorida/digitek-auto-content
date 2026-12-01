import controlCenterAuth from './control-center-auth.js';
import { createClient } from '@supabase/supabase-js';

export default async function controlCenterLogs(req, res) {
  controlCenterAuth(req, res, async () => {
    res.setHeader('Cache-Control', 'no-store');

    try {
      if (req.method !== 'GET') {
        return res.status(405).json({
          success: false,
          message: 'Method not allowed.'
        });
      }

      const supabase = createClient(
        process.env.SUPABASE_URL,
        process.env.SUPABASE_SERVICE_ROLE_KEY
      );

      const limit = Math.min(
        200,
        Math.max(1, Number.parseInt(req.query.limit, 10) || 100)
      );

      let query = supabase
        .from('cc_logs')
        .select('*', { count: 'exact' })
        .order('created_at', { ascending: false })
        .limit(limit);

      const moduleName = String(req.query.module || '').trim();
      const action = String(req.query.action || '').trim();

      if (moduleName && moduleName !== 'all') {
        query = query.eq('module', moduleName);
      }

      if (action && action !== 'all') {
        query = query.eq('action', action);
      }

      const { data, error, count } = await query;

      if (error) throw error;

      return res.status(200).json({
        success: true,
        total: count || 0,
        returned: data.length,
        limit,
        logs: data
      });

    } catch (error) {
      console.error('CC SYSTEM LOGS ERROR:', error);

      return res.status(500).json({
        success: false,
        message: error.message || 'Terjadi kesalahan server.'
      });
    }
  });
        }
