import controlCenterAuth from './control-center-auth.js';
import { createClient } from '@supabase/supabase-js';

export default async function controlCenterTransactions(req, res) {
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
        .from('cc_transactions_monitor')
        .select('*', { count: 'exact' })
        .order('created_at', { ascending: false })
        .limit(limit);

      const status = String(req.query.status || '').trim();
      const service = String(req.query.service || '').trim();

      if (status && status !== 'all') {
        query = query.eq('transaction_status', status);
      }

      if (service && service !== 'all') {
        query = query.eq('service_code', service);
      }

      const { data, error, count } = await query;

      if (error) throw error;

      return res.status(200).json({
        success: true,
        total: count || 0,
        returned: data.length,
        limit,
        transactions: data
      });

    } catch (error) {
      console.error('CC TRANSACTION MONITOR ERROR:', error);

      return res.status(500).json({
        success: false,
        message: error.message || 'Terjadi kesalahan server.'
      });
    }
  });
                             }
