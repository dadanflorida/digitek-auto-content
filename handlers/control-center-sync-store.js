import controlCenterAuth from './control-center-auth.js';
import { createClient } from '@supabase/supabase-js';
import { writeControlCenterLog } from './control-center-log.js';

export default async function controlCenterSyncStore(req, res) {
  controlCenterAuth(req, res, async () => {
    res.setHeader('Cache-Control', 'no-store');

    if (req.method !== 'POST') {
      return res.status(405).json({
        success: false,
        message: 'Method not allowed.'
      });
    }

    try {
      const apiUrl = process.env.DIGITEK_STORE_API_URL;
      const syncSecret = process.env.DIGITEK_STORE_SYNC_SECRET;

      if (!apiUrl || !syncSecret) {
        return res.status(500).json({
          success: false,
          message: 'Konfigurasi koneksi Digitek Store belum lengkap.'
        });
      }

      const supabase = createClient(
        process.env.SUPABASE_URL,
        process.env.SUPABASE_SERVICE_ROLE_KEY
      );

      const pageSize = 200;
      let offset = 0;
      let totalReceived = 0;
      let totalSaved = 0;
      let totalSkipped = 0;

      while (true) {
        const url = new URL(apiUrl);

        url.searchParams.set('limit', String(pageSize));
        url.searchParams.set('offset', String(offset));

        const response = await fetch(url, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${syncSecret}`,
            Accept: 'application/json'
          },
          signal: AbortSignal.timeout(20000)
        });

        if (!response.ok) {
          const message = await response.text();
          throw new Error(
            `Digitek Store API ${response.status}: ${message.slice(0, 300)}`
          );
        }

        const result = await response.json();

        if (!result.success || !Array.isArray(result.data)) {
          throw new Error('Format respons Digitek Store tidak valid.');
        }

        const records = result.data;
        totalReceived += records.length;

        const validRecords = records
          .filter(item => item.reference_id && item.transaction_status)
          .map(item => ({
            reference_id: item.reference_id,
            server_code: item.server_code || null,
            service_code: item.service_code || null,
            product_code: item.product_code || null,
            customer_destination: item.customer_destination || null,
            customer_whatsapp: item.customer_whatsapp || null,
            transaction_status: item.transaction_status,
            payment_status: item.payment_status || null,
            provider_reference: item.provider_reference || null,
            failure_reason: item.failure_reason || null,
            transaction_source: 'DIGITEK_STORE',
            created_at: item.created_at || null,
            updated_at: item.updated_at || null
          }));

        totalSkipped += records.length - validRecords.length;

        if (validRecords.length > 0) {
          const referenceIds = validRecords.map(item => item.reference_id);
          const { data: existingRows, error: existingError } = await supabase
            .from('cc_transactions_monitor')
            .select('*')
            .in('reference_id', referenceIds);

          if (existingError) throw existingError;

          const existingByReference = new Map(
            (existingRows || []).map(item => [item.reference_id, item])
          );

          const safeRecords = validRecords.map(incoming => {
            const existing = existingByReference.get(incoming.reference_id);
            if (!existing) return incoming;

            const merged = { ...incoming };
            for (const [key, value] of Object.entries(incoming)) {
              if (value === null || value === undefined || value === '') {
                merged[key] = existing[key] ?? value;
              }
            }
            return merged;
          });

          const { error } = await supabase
            .from('cc_transactions_monitor')
            .upsert(safeRecords, { onConflict: 'reference_id' });

          if (error) throw error;
          totalSaved += safeRecords.length;
        }

        if (records.length < pageSize) break;
        offset += pageSize;
      }

      const logResult = await writeControlCenterLog({
        action: 'sync',
        module: 'transactions',
        description: `Sinkronisasi Digitek Store berhasil. ${totalSaved} transaksi disimpan/diperbarui; ${totalSkipped} dilewati.`,
        metadata: {
          source: 'DIGITEK_STORE',
          total_received: totalReceived,
          total_saved: totalSaved,
          total_skipped: totalSkipped
        }
      });

      if (!logResult.success) {
        console.error('CC STORE SYNC LOG NOT SAVED:', logResult);
      }

      return res.status(200).json({
        success: true,
        message: 'Sinkronisasi Digitek Store berhasil.',
        total_received: totalReceived,
        total_saved: totalSaved,
        total_skipped: totalSkipped,
        log_saved: logResult.success,
        log_error: logResult.success ? null : logResult.error,
        log_error_code: logResult.success ? null : logResult.code
      });

    } catch (error) {
      console.error('CC STORE SYNC ERROR:', error);

      const logResult = await writeControlCenterLog({
        action: 'sync_failed',
        module: 'transactions',
        description: 'Sinkronisasi Digitek Store gagal.',
        metadata: {
          source: 'DIGITEK_STORE',
          error: String(error.message || 'Unknown error').slice(0, 300)
        }
      });

      if (!logResult.success) {
        console.error('CC STORE SYNC FAILURE LOG NOT SAVED:', logResult);
      }

      return res.status(500).json({
        success: false,
        message: 'Sinkronisasi transaksi Digitek Store gagal.',
        detail: error.message,
        failure_log_saved: logResult.success,
        failure_log_error: logResult.success ? null : logResult.error
      });
    }
  });
}
