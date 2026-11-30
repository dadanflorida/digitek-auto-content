import controlCenterAuth from './control-center-auth.js';
import { createClient } from '@supabase/supabase-js';

export default async function controlCenterServices(req, res) {
  controlCenterAuth(req, res, async () => {
    res.setHeader('Cache-Control', 'no-store');

    const supabase = createClient(
      process.env.SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );

    // GET: Membaca daftar layanan
    if (req.method === 'GET') {
      try {
        const { data, error } = await supabase
          .from('cc_services')
          .select('*')
          .order('created_at', { ascending: false });

        if (error) throw error;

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
    }

    // POST: Menambahkan layanan baru
    if (req.method === 'POST') {
      try {
        const {
          service_name,
          service_code,
          provider,
          status,
          description
        } = req.body || {};

        if (!service_name || !service_code) {
          return res.status(400).json({
            success: false,
            message: 'Nama layanan dan kode layanan wajib diisi.'
          });
        }

        const { data, error } = await supabase
          .from('cc_services')
          .insert([{
            service_name,
            service_code,
            provider: provider || null,
            status: status || 'active',
            description: description || null
          }])
          .select()
          .single();

        if (error) throw error;

        return res.status(201).json({
          success: true,
          message: 'Layanan berhasil ditambahkan.',
          service: data
        });

      } catch (error) {
        return res.status(500).json({
          success: false,
          message: 'Gagal menambahkan layanan.'
        });
      }
    }

    return res.status(405).json({
      success: false,
      message: 'Method not allowed.'
    });
  });
  }
