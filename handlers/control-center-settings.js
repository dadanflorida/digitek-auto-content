import controlCenterAuth from './control-center-auth.js';
import { createClient } from '@supabase/supabase-js';
import { writeControlCenterLog } from './control-center-log.js';

export default async function controlCenterSettings(req, res) {
controlCenterAuth(req, res, async () => {
res.setHeader('Cache-Control', 'no-store');

try {
  const supabase = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );

  // GET: membaca konfigurasi
  if (req.method === 'GET') {
    const { data, error } = await supabase
      .from('cc_settings')
      .select('*')
      .order('setting_key', { ascending: true });

    if (error) throw error;

    return res.status(200).json({
      success: true,
      total: data.length,
      settings: data
    });
  }

  // POST: menambah atau memperbarui konfigurasi
  if (req.method === 'POST') {
    const {
      setting_key,
      setting_value,
      description
    } = req.body || {};

    if (
      typeof setting_key !== 'string' ||
      !setting_key.trim() ||
      setting_value === undefined
    ) {
      return res.status(400).json({
        success: false,
        message: 'Kunci dan nilai pengaturan wajib diisi.'
      });
    }

    const key = setting_key.trim();

    // Cari pengaturan berdasarkan kunci
    const { data: existing, error: findError } = await supabase
      .from('cc_settings')
      .select('id')
      .eq('setting_key', key)
      .limit(1)
      .maybeSingle();

    if (findError) throw findError;

    let result;
    let action;

    if (existing) {
      action = 'update';

      result = await supabase
        .from('cc_settings')
        .update({
          setting_value,
          description: description || null,
          updated_at: new Date().toISOString()
        })
        .eq('id', existing.id)
        .select()
        .single();

    } else {
      action = 'create';

      result = await supabase
        .from('cc_settings')
        .insert([{
          setting_key: key,
          setting_value,
          description: description || null
        }])
        .select()
        .single();
    }

    if (result.error) throw result.error;

    // Catat aktivitas tanpa membocorkan nilai konfigurasi
    await writeControlCenterLog({
      action,
      module: 'settings',
      description: action === 'create'
        ? `Konfigurasi ${key} berhasil ditambahkan.`
        : `Konfigurasi ${key} berhasil diperbarui.`,
      metadata: {
        setting_key: key
      }
    });

    return res.status(200).json({
      success: true,
      message: 'Pengaturan berhasil disimpan.',
      setting: result.data
    });
  }

  return res.status(405).json({
    success: false,
    message: 'Method not allowed.'
  });

} catch (error) {
  console.error('CC SETTINGS ERROR:', error);

  return res.status(500).json({
    success: false,
    message: error.message || 'Terjadi kesalahan server.'
  });
}

});
      }
