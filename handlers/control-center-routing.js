import controlCenterAuth from './control-center-auth.js';
import { createClient } from '@supabase/supabase-js';
import { writeControlCenterLog } from './control-center-log.js';

export default async function controlCenterRouting(req, res) {
controlCenterAuth(req, res, async () => {
res.setHeader('Cache-Control', 'no-store');

try {
  const supabase = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );

  // GET: membaca routing, server, dan layanan
  if (req.method === 'GET') {
    const [routingResult, serverResult, serviceResult] =
      await Promise.all([
        supabase
          .from('cc_routing')
          .select('*')
          .order('priority', { ascending: true }),

        supabase
          .from('cc_servers')
          .select('*')
          .order('priority', { ascending: true }),

        supabase
          .from('cc_services')
          .select('service_code, service_name, status')
          .order('service_name', { ascending: true })
      ]);

    if (routingResult.error) throw routingResult.error;
    if (serverResult.error) throw serverResult.error;
    if (serviceResult.error) throw serviceResult.error;

    return res.status(200).json({
      success: true,
      total: routingResult.data.length,
      routing: routingResult.data,
      servers: serverResult.data,
      services: serviceResult.data
    });
  }

  // POST: menambahkan aturan routing
  if (req.method === 'POST') {
    const {
      service_code,
      server_id,
      priority,
      status,
      notes
    } = req.body || {};

    if (!service_code || !server_id) {
      return res.status(400).json({
        success: false,
        message: 'Layanan dan server wajib dipilih.'
      });
    }

    const { data: server, error: serverError } =
      await supabase
        .from('cc_servers')
        .select('id, server_code, server_name')
        .eq('id', server_id)
        .maybeSingle();

    if (serverError) throw serverError;

    if (!server) {
      return res.status(400).json({
        success: false,
        message: 'Server tidak ditemukan.'
      });
    }

    const { data: service, error: serviceError } =
      await supabase
        .from('cc_services')
        .select('service_code, service_name')
        .eq('service_code', service_code)
        .maybeSingle();

    if (serviceError) throw serviceError;

    if (!service) {
      return res.status(400).json({
        success: false,
        message: 'Layanan tidak ditemukan.'
      });
    }

    const { data, error } = await supabase
      .from('cc_routing')
      .insert([{
        service_code,
        server_id,
        priority: Math.max(1, Number(priority) || 1),
        status: status || 'inactive',
        notes: notes || null
      }])
      .select()
      .single();

    if (error) throw error;

    // Catat aktivitas setelah aturan routing berhasil disimpan
    await writeControlCenterLog({
      action: 'create',
      module: 'routing',
      description: `Routing layanan ${service.service_name} ke server ${server.server_name} berhasil ditambahkan.`,
      metadata: {
        service_code: data.service_code,
        server_code: server.server_code,
        priority: data.priority,
        status: data.status
      }
    });

    return res.status(201).json({
      success: true,
      message: 'Aturan routing berhasil ditambahkan.',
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
