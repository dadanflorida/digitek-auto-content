import controlCenterAuth from './control-center-auth.js';
import { createClient } from '@supabase/supabase-js';
import { writeControlCenterLog } from './control-center-log.js';

export default async function controlCenterProviders(req, res) {

  controlCenterAuth(req, res, async () => {

    res.setHeader('Cache-Control', 'no-store');

    try {

      const supabase = createClient(
        process.env.SUPABASE_URL,
        process.env.SUPABASE_SERVICE_ROLE_KEY
      );

      // GET — Daftar provider
      if (req.method === 'GET') {

        const { data, error } = await supabase
          .from('cc_providers')
          .select('*')
          .order('provider_name', { ascending: true });

        if (error) throw error;

        return res.status(200).json({
          success: true,
          total: data.length,
          providers: data
        });
      }

      // POST — Tambah provider
      if (req.method === 'POST') {

        const {
          provider_code,
          provider_name,
          provider_type,
          api_base_url,
          auth_type,
          status,
          description
        } = req.body || {};

        if (
          !provider_code?.trim() ||
          !provider_name?.trim()
        ) {
          return res.status(400).json({
            success: false,
            message: 'Kode dan nama provider wajib diisi.'
          });
        }

        const code = provider_code.trim().toUpperCase();

        if (!/^[A-Z0-9_-]+$/.test(code)) {
          return res.status(400).json({
            success: false,
            message: 'Kode provider hanya boleh berisi huruf, angka, tanda hubung, dan garis bawah.'
          });
        }

        const allowedTypes = [
          'api',
          'manual',
          'affiliate'
        ];

        const allowedStatuses = [
          'active',
          'inactive',
          'maintenance'
        ];

        const type = provider_type || 'api';
        const providerStatus = status || 'inactive';

        if (!allowedTypes.includes(type)) {
          return res.status(400).json({
            success: false,
            message: 'Jenis provider tidak valid.'
          });
        }

        if (!allowedStatuses.includes(providerStatus)) {
          return res.status(400).json({
            success: false,
            message: 'Status provider tidak valid.'
          });
        }

        const { data, error } = await supabase
          .from('cc_providers')
          .insert([{
            provider_code: code,
            provider_name: provider_name.trim(),
            provider_type: type,
            api_base_url: api_base_url?.trim() || null,
            auth_type: auth_type?.trim() || null,
            status: providerStatus,
            description: description?.trim() || null,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
          }])
          .select()
          .single();

        if (error) throw error;

        try {
          await writeControlCenterLog({
            action: 'create',
            module: 'providers',
            description: `Provider ${data.provider_name} berhasil ditambahkan.`,
            metadata: {
              provider_code: data.provider_code,
              provider_type: data.provider_type,
              status: data.status
            }
          });
        } catch (logError) {
          console.error('PROVIDER LOG ERROR:', logError);
        }

        return res.status(201).json({
          success: true,
          message: 'Provider berhasil ditambahkan.',
          provider: data
        });
      }

      return res.status(405).json({
        success: false,
        message: 'Method not allowed.'
      });

    } catch (error) {

      console.error('CC PROVIDERS ERROR:', error);

      return res.status(500).json({
        success: false,
        message: error.message || 'Terjadi kesalahan server.'
      });

    }

  });

        }
