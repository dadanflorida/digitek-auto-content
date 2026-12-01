import controlCenterAuth from './control-center-auth.js';
import { createClient } from '@supabase/supabase-js';
import { writeControlCenterLog } from './control-center-log.js';

export default async function controlCenterPricing(req, res) {
controlCenterAuth(req, res, async () => {
res.setHeader('Cache-Control', 'no-store');

try {
  const supabase = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );

  // GET: membaca daftar harga dan produk
  if (req.method === 'GET') {
    const [pricingResult, productResult] = await Promise.all([
      supabase
        .from('cc_pricing')
        .select('*')
        .order('created_at', { ascending: false }),

      supabase
        .from('cc_products')
        .select('product_code, product_name, service_code, nominal')
        .order('product_name', { ascending: true })
    ]);

    if (pricingResult.error) throw pricingResult.error;
    if (productResult.error) throw productResult.error;

    return res.status(200).json({
      success: true,
      total: pricingResult.data.length,
      pricing: pricingResult.data,
      products: productResult.data
    });
  }

  // POST: menambahkan aturan harga
  if (req.method === 'POST') {
    const {
      product_code,
      base_price,
      markup,
      selling_price,
      pricing_type,
      status
    } = req.body || {};

    if (!product_code) {
      return res.status(400).json({
        success: false,
        message: 'Produk wajib dipilih.'
      });
    }

    const base = Number(base_price);
    const margin = Number(markup);
    const submittedPrice = Number(selling_price);

    if (
      !Number.isFinite(base) ||
      !Number.isFinite(margin) ||
      base < 0 ||
      margin < 0
    ) {
      return res.status(400).json({
        success: false,
        message: 'Harga dasar dan markup tidak valid.'
      });
    }

    const type = pricing_type || 'fixed';

    if (!['fixed', 'percentage'].includes(type)) {
      return res.status(400).json({
        success: false,
        message: 'Jenis harga tidak valid.'
      });
    }

    // Perhitungan harga jual
    const finalPrice = type === 'percentage'
      ? base + (base * margin / 100)
      : submittedPrice;

    if (!Number.isFinite(finalPrice) || finalPrice < 0) {
      return res.status(400).json({
        success: false,
        message: 'Harga jual tidak valid.'
      });
    }

    // Pastikan produk tersedia
    const { data: product, error: productError } =
      await supabase
        .from('cc_products')
        .select('product_code, product_name')
        .eq('product_code', product_code)
        .maybeSingle();

    if (productError) throw productError;

    if (!product) {
      return res.status(400).json({
        success: false,
        message: 'Produk tidak ditemukan.'
      });
    }

    // Simpan aturan harga
    const { data, error } = await supabase
      .from('cc_pricing')
      .insert([{
        product_code,
        base_price: base,
        markup: margin,
        selling_price: finalPrice,
        pricing_type: type,
        status: status || 'inactive'
      }])
      .select()
      .single();

    if (error) throw error;

    // Catat aktivitas setelah penyimpanan berhasil
    await writeControlCenterLog({
      action: 'create',
      module: 'pricing',
      description: `Aturan harga produk ${product.product_name} berhasil ditambahkan.`,
      metadata: {
        product_code: data.product_code,
        base_price: data.base_price,
        markup: data.markup,
        selling_price: data.selling_price,
        pricing_type: data.pricing_type,
        status: data.status
      }
    });

    return res.status(201).json({
      success: true,
      message: 'Aturan harga berhasil ditambahkan.',
      pricing: data
    });
  }

  return res.status(405).json({
    success: false,
    message: 'Method not allowed.'
  });

} catch (error) {
  console.error('CC PRICING ERROR:', error);

  return res.status(500).json({
    success: false,
    message: error.message || 'Terjadi kesalahan server.'
  });
}

});
}
