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

      if (req.method === 'POST' || req.method === 'PUT') {
        const isUpdate = req.method === 'PUT';
        const {
          id,
          product_code,
          base_price,
          markup,
          selling_price,
          pricing_type,
          status
        } = req.body || {};

        if (isUpdate && !id) {
          return res.status(400).json({
            success: false,
            message: 'ID aturan harga wajib disertakan untuk perubahan.'
          });
        }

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
          base_price === '' || base_price === null || base_price === undefined ||
          markup === '' || markup === null || markup === undefined ||
          !Number.isFinite(base) || !Number.isFinite(margin) ||
          base < 0 || margin < 0
        ) {
          return res.status(400).json({
            success: false,
            message: 'Harga modal dan markup harus berupa angka nol atau lebih.'
          });
        }

        const type = pricing_type || 'fixed';
        if (!['fixed', 'percentage'].includes(type)) {
          return res.status(400).json({
            success: false,
            message: 'Metode penetapan harga tidak valid.'
          });
        }

        const ruleStatus = status || 'inactive';
        if (!['active', 'inactive'].includes(ruleStatus)) {
          return res.status(400).json({
            success: false,
            message: 'Status aturan harga tidak valid.'
          });
        }

        if (type === 'fixed' && (
          selling_price === '' || selling_price === null ||
          selling_price === undefined ||
          !Number.isFinite(submittedPrice) || submittedPrice < 0
        )) {
          return res.status(400).json({
            success: false,
            message: 'Harga jual tetap harus berupa angka nol atau lebih.'
          });
        }

        const finalPrice = type === 'percentage'
          ? base + (base * margin / 100)
          : submittedPrice;

        if (!Number.isFinite(finalPrice) || finalPrice < 0) {
          return res.status(400).json({
            success: false,
            message: 'Hasil perhitungan harga jual tidak valid.'
          });
        }

        const { data: product, error: productError } = await supabase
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

        if (isUpdate) {
          const { data: existing, error: existingError } = await supabase
            .from('cc_pricing')
            .select('id, product_code')
            .eq('id', id)
            .maybeSingle();

          if (existingError) throw existingError;
          if (!existing) {
            return res.status(404).json({
              success: false,
              message: 'Aturan harga yang akan diubah tidak ditemukan.'
            });
          }
        } else {
          const { data: duplicate, error: duplicateError } = await supabase
            .from('cc_pricing')
            .select('id')
            .eq('product_code', product_code)
            .maybeSingle();

          if (duplicateError) throw duplicateError;
          if (duplicate) {
            return res.status(409).json({
              success: false,
              message: 'Produk ini sudah memiliki aturan harga. Gunakan fitur Edit untuk mengubahnya.'
            });
          }
        }

        const values = {
          product_code,
          base_price: base,
          markup: margin,
          selling_price: finalPrice,
          pricing_type: type,
          status: ruleStatus,
          updated_at: new Date().toISOString()
        };

        const writeQuery = isUpdate
          ? supabase.from('cc_pricing').update(values).eq('id', id)
          : supabase.from('cc_pricing').insert([values]);

        const { data, error } = await writeQuery.select().single();

        if (error) {
          if (error.code === '23505') {
            return res.status(409).json({
              success: false,
              message: 'Produk tersebut sudah memiliki aturan harga. Pilih produk lain atau edit aturan yang sudah ada.'
            });
          }
          throw error;
        }

        await writeControlCenterLog({
          action: isUpdate ? 'update' : 'create',
          module: 'pricing',
          description: `Aturan harga produk ${product.product_name} berhasil ${isUpdate ? 'diperbarui' : 'ditambahkan'}.`,
          metadata: {
            id: data.id,
            product_code: data.product_code,
            base_price: data.base_price,
            markup: data.markup,
            selling_price: data.selling_price,
            pricing_type: data.pricing_type,
            status: data.status
          }
        });

        return res.status(isUpdate ? 200 : 201).json({
          success: true,
          message: isUpdate
            ? 'Aturan harga berhasil diperbarui.'
            : 'Aturan harga berhasil ditambahkan.',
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
