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
        
        }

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
  typeof provider_code !== 'string' ||
  typeof provider_name !== 'string' ||
  !provider_code.trim() ||
  !provider_name.trim()
) {
  return res.status(400).json({
    success: false,
    message: 'Kode dan nama provider wajib diisi dalam format teks.'
  });
}

       if (provider_name.trim().length > 100) {
  return res.status(400).json({
    success: false,
    message: 'Nama provider maksimal 100 karakter.'
  });
       } 
          
        const code = provider_code.trim().toUpperCase();

        if (!code) {
  return res.status(400).json({
    success: false,
    message: 'Kode provider tidak boleh kosong.'
  });  
}

        if (code.length > 50) {
  return res.status(400).json({
    success: false,
    message: 'Kode provider maksimal 50 karakter.'
  });
}

        if (!/^[A-Z0-9_-]+$/.test(code)) {
          return res.status(400).json({
            success: false,
            message: 'Kode provider hanya boleh berisi huruf, angka, tanda hubung, dan garis bawah.'
          });
        }

        const { data: existingProvider, error: checkError } = await supabase
  .from('cc_providers')
  .select('id')
  .eq('provider_code', code)
  .maybeSingle();

if (checkError) throw checkError;

if (existingProvider) {
  return res.status(409).json({
    success: false,
    message: 'Kode provider sudah terdaftar.'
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

        if (provider_type !== undefined && provider_type !== null) {
  if (typeof provider_type !== 'string') {
    return res.status(400).json({
      success: false,
      message: 'Jenis provider harus berupa teks.'
    });
  }  
}

        const type = provider_type || 'api';

        if (status !== undefined && status !== null) {
  if (typeof status !== 'string') {
    return res.status(400).json({
      success: false,
      message: 'Status provider harus berupa teks.'
    });
  }
        }
        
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

if (api_base_url !== undefined && api_base_url !== null) {
  if (typeof api_base_url !== 'string') {
    return res.status(400).json({
      success: false,
      message: 'URL API harus berupa teks.'
    });
  }

  const apiUrl = api_base_url.trim();

  if (apiUrl) {
    try {
      const parsedUrl = new URL(apiUrl);

      if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
        throw new Error('Invalid protocol');
      }
    } catch {
      return res.status(400).json({
        success: false,
        message: 'Format URL API tidak valid.'
      });
    }
  }
}

       if (auth_type !== undefined && auth_type !== null) {
  if (typeof auth_type !== 'string') {
    return res.status(400).json({
      success: false,
      message: 'Jenis autentikasi harus berupa teks.'
    });
  }
} 

        if (description !== undefined && description !== null) {
  if (typeof description !== 'string') {
    return res.status(400).json({
      success: false,
      message: 'Deskripsi harus berupa teks.'
    });
  }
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

        if (error) {
  if (error.code === '23505') {
    return res.status(409).json({
      success: false,
      message: 'Kode provider sudah terdaftar. Gunakan kode lain.'
    });
  }

  throw error;
}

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

            // PATCH — Edit informasi dan status provider
      if (req.method === 'PATCH') {

        const {
          id,
          provider_code,
          provider_name,
          provider_type,
          api_base_url,
          auth_type,
          status,
          description
        } = req.body || {};

        if (!id) {
  return res.status(400).json({
    success: false,
    message: 'ID provider wajib diisi.'
  });
        }

        if (
  !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
) {
  return res.status(400).json({
    success: false,
    message: 'Format ID provider tidak valid.'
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

        const updates = {};

        if (provider_code !== undefined) {
          if (typeof provider_code !== 'string') {
  return res.status(400).json({
    success: false,
    message: 'Kode provider harus berupa teks.'
  });
}

const code = provider_code.trim().toUpperCase();

if (!code) {
  return res.status(400).json({
    success: false,
    message: 'Kode provider tidak boleh kosong.'
  });
}

if (code.length > 50) {
  return res.status(400).json({
    success: false,
    message: 'Kode provider maksimal 50 karakter.'
  });
}
          
          if (!/^[A-Z0-9_-]+$/.test(code)) {
            return res.status(400).json({
              success: false,
              message: 'Kode provider tidak valid.'
            });
          }

        const { data: existingCode, error: codeCheckError } = await supabase
  .from('cc_providers')
  .select('id')
  .eq('provider_code', code)
  .neq('id', id)
  .maybeSingle();

if (codeCheckError) throw codeCheckError;

if (existingCode) {
  return res.status(409).json({
    success: false,
    message: 'Kode provider sudah digunakan provider lain.'
  });
}

        updates.provider_code = code;
            }

        if (provider_name !== undefined) {
          if (typeof provider_name !== 'string') {
  return res.status(400).json({
    success: false,
    message: 'Nama provider harus berupa teks.'
  });
}

const name = provider_name.trim();
          if (name.length > 100) {
  return res.status(400).json({
    success: false,
    message: 'Nama provider maksimal 100 karakter.'
  });
          }
          if (!name) {
            return res.status(400).json({
              success: false,
              message: 'Nama provider tidak boleh kosong.'
            });
          }

          updates.provider_name = name;
        }

        if (provider_type !== undefined) {
          if (typeof provider_type !== 'string') {
  return res.status(400).json({
    success: false,
    message: 'Jenis provider harus berupa teks.'
  });
          }
          if (!allowedTypes.includes(provider_type)) {
            return res.status(400).json({
              success: false,
              message: 'Jenis provider tidak valid.'
            });
          }

          updates.provider_type = provider_type;
        }

        if (status !== undefined) {
          if (typeof status !== 'string') {
  return res.status(400).json({
    success: false,
    message: 'Status provider harus berupa teks.'
  });
          }
          if (!allowedStatuses.includes(status)) {
            return res.status(400).json({
              success: false,
              message: 'Status provider tidak valid.'
            });
          }

          updates.status = status;
        }

        if (api_base_url !== undefined) {
  if (typeof api_base_url !== 'string') {
    return res.status(400).json({
      success: false,
      message: 'URL API harus berupa teks.'
    });
  }

  const apiUrl = api_base_url.trim();

  if (apiUrl) {
    try {
      const parsedUrl = new URL(apiUrl);

      if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
        throw new Error('Invalid protocol');
      }
    } catch {
      return res.status(400).json({
        success: false,
        message: 'Format URL API tidak valid.'
      });
    }
  }

  updates.api_base_url = apiUrl || null;
}

        if (auth_type !== undefined) {
  if (typeof auth_type !== 'string') {
    return res.status(400).json({
      success: false,
      message: 'Jenis autentikasi harus berupa teks.'
    });
  }

  updates.auth_type =
    auth_type.trim() || null;
}

        if (description !== undefined) {
  if (typeof description !== 'string') {
    return res.status(400).json({
      success: false,
      message: 'Deskripsi harus berupa teks.'
    });
  }

  updates.description =
    description.trim() || null;
}

        if (Object.keys(updates).length === 0) {
          return res.status(400).json({
            success: false,
            message: 'Tidak ada data yang diubah.'
          });
        }

        updates.updated_at = new Date().toISOString();

        const { data, error } = await supabase
          .from('cc_providers')
          .update(updates)
          .eq('id', id)
          .select()
          .single();

        if (error) {
  if (error.code === '23505') {
    return res.status(409).json({
      success: false,
      message: 'Kode provider sudah digunakan provider lain.'
    });
  }

  if (error.code === 'PGRST116') {
    return res.status(404).json({
      success: false,
      message: 'Provider tidak ditemukan.'
    });
  }

  throw error;
}
        try {
          await writeControlCenterLog({
            action: 'update',
            module: 'providers',
            description: `Provider ${data.provider_name} berhasil diperbarui.`,
            metadata: {
              provider_id: data.id,
              provider_code: data.provider_code,
              changed_fields: Object.keys(updates)
            }
          });
        } catch (logError) {
          console.error('PROVIDER LOG ERROR:', logError);
        }

        return res.status(200).json({
          success: true,
          message: 'Provider berhasil diperbarui.',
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
