import controlCenterAuth from './control-center-auth.js';
import { createClient } from '@supabase/supabase-js';
import { writeControlCenterLog } from './control-center-log.js';

const PRODUCT_TYPES = ['digital', 'physical', 'internal'];
const SOURCE_TYPES = ['provider', 'supplier', 'internal'];
const PRODUCT_STATUSES = ['active', 'inactive'];

function optionalNumber(value) {
  if (value === '' || value === null || value === undefined) {
    return null;
  }

  const number = Number(value);

  return Number.isFinite(number) ? number : NaN;
}

export default async function controlCenterProducts(req, res) {
  controlCenterAuth(req, res, async () => {
    res.setHeader('Cache-Control', 'no-store');

    try {
      const supabase = createClient(
        process.env.SUPABASE_URL,
        process.env.SUPABASE_SERVICE_ROLE_KEY
      );

      // =====================================
      // GET: MEMBACA PRODUK DAN LAYANAN
      // =====================================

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

      // =====================================
      // POST: MENAMBAHKAN PRODUK MANUAL
      // =====================================

      if (req.method === 'POST') {
        const {
          product_code,
          product_name,
          service_code,
          description,
          nominal,
          selling_price,
          status,
          sort_order,

          // Kolom katalog baru
          product_type,
          cost_price,
          stock_quantity,
          sku,
          weight_gram,
          source_type

        } = req.body || {};

        // -------------------------------------
        // VALIDASI IDENTITAS PRODUK
        // -------------------------------------

        if (
          typeof product_code !== 'string' ||
          !product_code.trim() ||
          typeof product_name !== 'string' ||
          !product_name.trim() ||
          typeof service_code !== 'string' ||
          !service_code.trim()
        ) {
          return res.status(400).json({
            success: false,
            message: 'Kode produk, nama produk, dan layanan wajib diisi.'
          });
        }

        // -------------------------------------
        // VALIDASI LAYANAN
        // -------------------------------------

        const { data: service, error: serviceError } =
          await supabase
            .from('cc_services')
            .select('service_code, service_name')
            .eq('service_code', service_code.trim())
            .maybeSingle();

        if (serviceError) throw serviceError;

        if (!service) {
          return res.status(400).json({
            success: false,
            message: 'Layanan tidak ditemukan.'
          });
        }

        // -------------------------------------
        // VALIDASI JENIS PRODUK DAN SUMBER
        // -------------------------------------

        const productType = product_type || 'digital';
        const sourceType = source_type || 'provider';
        const productStatus = status || 'inactive';

        if (!PRODUCT_TYPES.includes(productType)) {
          return res.status(400).json({
            success: false,
            message: 'Jenis produk tidak valid.'
          });
        }

        if (!SOURCE_TYPES.includes(sourceType)) {
          return res.status(400).json({
            success: false,
            message: 'Sumber produk tidak valid.'
          });
        }

        if (!PRODUCT_STATUSES.includes(productStatus)) {
          return res.status(400).json({
            success: false,
            message: 'Status produk tidak valid.'
          });
        }

        // -------------------------------------
        // VALIDASI HARGA
        // -------------------------------------

        const price = Number(selling_price);
        const costPrice = optionalNumber(cost_price ?? 0);
        const productNominal = optionalNumber(nominal);

        if (!Number.isFinite(price) || price < 0) {
          return res.status(400).json({
            success: false,
            message: 'Harga jual tidak valid.'
          });
        }

        if (!Number.isFinite(costPrice) || costPrice < 0) {
          return res.status(400).json({
            success: false,
            message: 'Harga modal tidak valid.'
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

        // -------------------------------------
        // VALIDASI STOK DAN BERAT
        // -------------------------------------

        const stockQuantity = optionalNumber(stock_quantity);
        const weightGram = optionalNumber(weight_gram);

        if (
          stockQuantity !== null &&
          (
            !Number.isInteger(stockQuantity) ||
            stockQuantity < 0
          )
        ) {
          return res.status(400).json({
            success: false,
            message: 'Jumlah stok harus berupa bilangan bulat positif atau nol.'
          });
        }

        if (
          weightGram !== null &&
          (
            !Number.isInteger(weightGram) ||
            weightGram < 0
          )
        ) {
          return res.status(400).json({
            success: false,
            message: 'Berat produk tidak valid.'
          });
        }

        // -------------------------------------
        // SIMPAN PRODUK
        // -------------------------------------

        const { data, error } = await supabase
          .from('cc_products')
          .insert([{
            product_code: product_code.trim(),
            product_name: product_name.trim(),
            service_code: service_code.trim(),

            description: description || null,
            nominal: productNominal,

            selling_price: price,
            cost_price: costPrice,

            product_type: productType,
            source_type: sourceType,

            stock_quantity: stockQuantity,
            sku: sku?.trim() || null,
            weight_gram: weightGram,

            status: productStatus,
            sort_order: Math.max(
              0,
              Number(sort_order) || 0
            )
          }])
          .select()
          .single();

        if (error) throw error;

        // -------------------------------------
        // CATAT AKTIVITAS CONTROL CENTER
        // -------------------------------------

        await writeControlCenterLog({
          action: 'create',
          module: 'products',

          description:
            `Produk ${data.product_name} berhasil ditambahkan.`,

          metadata: {
            product_code: data.product_code,
            product_type: data.product_type,
            source_type: data.source_type,
            service_code: data.service_code,

            cost_price: data.cost_price,
            selling_price: data.selling_price,

            stock_quantity: data.stock_quantity,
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
