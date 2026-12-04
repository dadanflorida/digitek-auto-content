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

      if (req.method === 'GET') {
        const [routingResult, serverResult, serviceResult] = await Promise.all([
          supabase.from('cc_routing').select('*').order('priority', { ascending: true }),
          supabase.from('cc_servers').select('*').order('priority', { ascending: true }),
          supabase.from('cc_services').select('service_code, service_name, status').order('service_name', { ascending: true })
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

      if (req.method === 'POST' || req.method === 'PUT') {
        const { id, service_code, server_id, priority, status, notes } = req.body || {};
        const isUpdate = req.method === 'PUT';
        const normalizedStatus = status === 'active' ? 'active' : 'inactive';

        if (isUpdate && !id) {
          return res.status(400).json({ success: false, message: 'ID aturan routing wajib disertakan.' });
        }
        if (!service_code || !server_id) {
          return res.status(400).json({ success: false, message: 'Layanan dan server wajib dipilih.' });
        }

        const { data: server, error: serverError } = await supabase
          .from('cc_servers')
          .select('id, server_code, server_name, status')
          .eq('id', server_id)
          .maybeSingle();

        if (serverError) throw serverError;
        if (!server) {
          return res.status(400).json({ success: false, message: 'Server tidak ditemukan.' });
        }
        if (normalizedStatus === 'active' && server.status !== 'active') {
          return res.status(400).json({
            success: false,
            message: 'Server masih Inactive. Aktifkan server terlebih dahulu atau ubah Status Routing menjadi Inactive.'
          });
        }

        const { data: service, error: serviceError } = await supabase
          .from('cc_services')
          .select('service_code, service_name, status')
          .eq('service_code', service_code)
          .maybeSingle();

        if (serviceError) throw serviceError;
        if (!service) {
          return res.status(400).json({ success: false, message: 'Layanan tidak ditemukan.' });
        }
        if (normalizedStatus === 'active' && service.status !== 'active') {
          return res.status(400).json({
            success: false,
            message: 'Layanan masih Inactive. Aktifkan layanan terlebih dahulu atau ubah Status Routing menjadi Inactive.'
          });
        }

        const payload = {
          service_code,
          server_id,
          priority: Math.max(1, Number(priority) || 1),
          status: normalizedStatus,
          notes: notes || null
        };

        let query;
        if (isUpdate) {
          query = supabase.from('cc_routing').update(payload).eq('id', id);
        } else {
          const { data: duplicate, error: duplicateError } = await supabase
            .from('cc_routing')
            .select('id')
            .eq('service_code', service_code)
            .eq('server_id', server_id)
            .maybeSingle();

          if (duplicateError) throw duplicateError;
          if (duplicate) {
            return res.status(409).json({
              success: false,
              message: 'Aturan untuk kombinasi layanan dan server ini sudah ada. Gunakan tombol Edit pada aturan yang tersedia.'
            });
          }
          query = supabase.from('cc_routing').insert([payload]);
        }

        const { data, error } = await query.select().single();
        if (error) {
          if (error.code === '23505') {
            return res.status(409).json({
              success: false,
              message: 'Kombinasi layanan dan server sudah terdaftar. Edit aturan yang sudah ada.'
            });
          }
          throw error;
        }

        await writeControlCenterLog({
          action: isUpdate ? 'update' : 'create',
          module: 'routing',
          description: `Routing layanan ${service.service_name} ke server ${server.server_name} berhasil ${isUpdate ? 'diperbarui' : 'ditambahkan'}.`,
          metadata: {
            routing_id: data.id,
            service_code: data.service_code,
            server_code: server.server_code,
            priority: data.priority,
            status: data.status
          }
        });

        return res.status(isUpdate ? 200 : 201).json({
          success: true,
          message: isUpdate ? 'Aturan routing berhasil diperbarui.' : 'Aturan routing berhasil ditambahkan.',
          routing: data
        });
      }

      return res.status(405).json({ success: false, message: 'Method not allowed.' });
    } catch (error) {
      console.error('CC ROUTING ERROR:', error);
      return res.status(500).json({
        success: false,
        message: error.message || 'Terjadi kesalahan server.'
      });
    }
  });
}
