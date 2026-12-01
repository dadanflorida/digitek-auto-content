import controlCenterAuth from './control-center-auth.js';
import { createClient } from '@supabase/supabase-js';
import { writeControlCenterLog } from './control-center-log.js';

export default async function controlCenterServers(req, res) {
controlCenterAuth(req, res, async () => {
res.setHeader('Cache-Control', 'no-store');

try {
  const supabase = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );

  // GET: membaca daftar server
  if (req.method === 'GET') {
    const { data, error } = await supabase
      .from('cc_servers')
      .select('*')
      .order('priority', { ascending: true });

    if (error) throw error;

    return res.status(200).json({
      success: true,
      total: data.length,
      servers: data
    });
  }

  // POST: mendaftarkan server
  if (req.method === 'POST') {
    const {
      server_code,
      server_name,
      provider_name,
      base_url,
      server_type,
      status,
      priority,
      notes
    } = req.body || {};

    if (
      !server_code?.trim() ||
      !server_name?.trim() ||
      !provider_name?.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: 'Kode server, nama server, dan provider wajib diisi.'
      });
    }

    const { data, error } = await supabase
      .from('cc_servers')
      .insert([{
        server_code: server_code.trim(),
        server_name: server_name.trim(),
        provider_name: provider_name.trim(),
        base_url: base_url || null,
        server_type: server_type || 'h2h',
        status: status || 'inactive',
        priority: Math.max(1, Number(priority) || 1),
        notes: notes || null
      }])
      .select()
      .single();

    if (error) throw error;

    // Catat aktivitas setelah server berhasil didaftarkan
    await writeControlCenterLog({
      action: 'create',
      module: 'servers',
      description: `Server ${data.server_name} berhasil didaftarkan.`,
      metadata: {
        server_code: data.server_code,
        provider_name: data.provider_name,
        server_type: data.server_type,
        status: data.status,
        priority: data.priority
      }
    });

    return res.status(201).json({
      success: true,
      message: 'Server berhasil didaftarkan.',
      server: data
    });
  }

  return res.status(405).json({
    success: false,
    message: 'Method not allowed.'
  });

} catch (error) {
  console.error('CC SERVERS ERROR:', error);

  return res.status(500).json({
    success: false,
    message: error.message || 'Terjadi kesalahan server.'
  });
}

});
}
