import controlCenterAuth from './control-center-auth.js';
import { createClient } from '@supabase/supabase-js';
import { writeControlCenterLog } from './control-center-log.js';

export default async function controlCenterServices(req, res) {
controlCenterAuth(req, res, async () => {
res.setHeader('Cache-Control', 'no-store');

try {
  const supabase = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );

  // GET: membaca layanan
  if (req.method === 'GET') {
    const { data, error } = await supabase
      .from('cc_services')
      .select('*')
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: false });

    if (error) throw error;

    return res.status(200).json({
      success: true,
      total: data.length,
      services: data
    });
  }

  // POST: menambahkan layanan
  if (req.method === 'POST') {
    const {
      service_name,
      service_code,
      provider,
      status,
      description,
      category,
      sort_order,
      icon
    } = req.body || {};

    if (!service_name?.trim() || !service_code?.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Nama layanan dan kode layanan wajib diisi.'
      });
    }

    const serviceStatus = status || 'inactive';
    if (!['active', 'inactive'].includes(serviceStatus)) {
      return res.status(400).json({
        success: false,
        message: 'Status layanan tidak valid.'
      });
    }

    const providerCode = typeof provider === 'string' ? provider.trim() : '';

    if (providerCode) {
      const { data: selectedProvider, error: providerError } = await supabase
        .from('cc_providers')
        .select('provider_code, provider_name, status')
        .eq('provider_code', providerCode)
        .maybeSingle();

      if (providerError) throw providerError;

      if (!selectedProvider) {
        return res.status(400).json({
          success: false,
          message: 'Provider yang dipilih tidak ditemukan. Muat ulang daftar provider.'
        });
      }

      if (serviceStatus === 'active' && selectedProvider.status !== 'active') {
        return res.status(400).json({
          success: false,
          message: 'Provider ' + selectedProvider.provider_name + ' masih Nonaktif. Aktifkan provider terlebih dahulu atau ubah status layanan menjadi Nonaktif.'
        });
      }
    }

    const { data, error } = await supabase
      .from('cc_services')
      .insert([{
        service_name: service_name.trim(),
        service_code: service_code.trim(),
        provider: providerCode || null,
        description: description || null,
        category: category || 'Umum',
        status: serviceStatus,
        sort_order: Number(sort_order) || 0,
        icon: icon || null
      }])
      .select()
      .single();

    if (error) throw error;

    // Catat aktivitas setelah layanan berhasil disimpan
    await writeControlCenterLog({
      action: 'create',
      module: 'services',
      description: `Layanan ${data.service_name} berhasil ditambahkan.`,
      metadata: {
        service_code: data.service_code,
        provider: data.provider,
        status: data.status
      }
    });

    return res.status(201).json({
      success: true,
      message: 'Layanan berhasil ditambahkan.',
      service: data
    });
  }

  return res.status(405).json({
    success: false,
    message: 'Method not allowed.'
  });

} catch (error) {
  console.error('CC SERVICES ERROR:', error);

  return res.status(500).json({
    success: false,
    message: error.message || 'Terjadi kesalahan server.'
  });
}

});
    }
