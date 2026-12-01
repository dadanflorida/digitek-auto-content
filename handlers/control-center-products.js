import controlCenterAuth from './control-center-auth.js';
import { createClient } from '@supabase/supabase-js';
import { writeControlCenterLog } from './control-center-log.js';

export default async function controlCenterProducts(req, res) {
controlCenterAuth(req, res, async () => {
res.setHeader('Cache-Control', 'no-store');

try {
  const supabase = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );

  // GET: membaca produk dan daftar layanan
  if (req.method === 'GET') {
    const [productResult, serviceResult] = await Promise.all([
      supabase
        .from('cc_products')
        .select('*')
        .order('sort_order', { ascending: true }),

      supabase
        .from('cc_services')
        .select('service_code, service_name')
        .order('service_name', { ascending: true })
    ]);

    if (productResult.error) throw productResult.error;
    if (serviceResult.error) throw serviceResult.error;

    return res.status(200).json({
      success: true,
      total: productResult.data.length,
      products: productResult.data,
      services: serviceResult.data
    });
  }

  // POST: menambahkan produk
  if (req.method === 'POST') {
    const {
      product_code,
      product_name,
      service_code,
      description,
      nominal,
      selling_price,
      status,
      sort_order
    } = req.body || {};

    if (
      !product_code?.trim() ||
      !product_name?.trim() ||
      !service_code
    ) {
      return res.status(400).json({
        success: false,
        message: 'Kode produk, nama produk, dan layanan wajib diisi.'
      });
    }

    const { data: service, error: serviceError } = await supabase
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

    const price = Number(selling_price);
    const productNominal =
      nominal === '' || nominal == null ? null : Number(nominal);

    if (!Number.isFinite(price) || price < 0) {
      return res.status(400).json({
        success: false,
        message: 'Harga jual tidak valid.'
      });
    }

    if (
      productNominal !== null &&
      (!Number.isFinite(productNominal) || productNominal < 0)
    ) {
      return res.status(400).json({
        success: false,
        message: 'Nominal produk tidak valid.'
      });
    }

    const { data, error } = await supabase
      .from('cc_products')
      .insert([{
        product_code: product_code.trim(),
        product_name: product_name.trim(),
        service_code,
        description: description || null,
        nominal: productNominal,
        selling_price: price,
        status: status || 'inactive',
        sort_order: Math.max(0, Number(sort_order) || 0)
      }])
      .select()
      .single();

    if (error) throw error;

    // Catat aktivitas setelah produk berhasil disimpan
    await writeControlCenterLog({
      action: 'create',
      module: 'products',
      description: `Produk ${data.product_name} berhasil ditambahkan.`,
      metadata: {
        product_code: data.product_code,
        service_code: data.service_code,
        nominal: data.nominal,
        selling_price: data.selling_price,
        status: data.status
      }
    });

    return res.status(201).json({
      success: true,
      message: 'Produk berhasil ditambahkan.',
      product: data
    });
  }

  return res.status(405).json({
    success: false,
    message: 'Method not allowed.'
  });

} catch (error) {
  console.error('CC PRODUCTS ERROR:', error);

  return res.status(500).json({
    success: false,
    message: error.message || 'Terjadi kesalahan server.'
  });
}

});
      }
