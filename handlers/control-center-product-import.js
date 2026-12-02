import crypto from 'crypto';
import controlCenterAuth from './control-center-auth.js';
import { createClient } from '@supabase/supabase-js';
import { writeControlCenterLog } from './control-center-log.js';

import multer from 'multer';
import XLSX from 'xlsx';
import { XMLParser } from 'fast-xml-parser';

// =====================================
// KONFIGURASI UPLOAD
// =====================================

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 1
  }
});

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  trimValues: true
});

// =====================================
// KONFIGURASI VALIDASI
// =====================================

const SOURCE_TYPES = [
  'provider',
  'supplier',
  'internal'
];

const IMPORT_METHODS = [
  'csv',
  'excel',
  'json',
  'xml'
];

const PRODUCT_TYPES = [
  'digital',
  'physical',
  'internal'
];

const MAX_ROWS = 500;

// =====================================
// FUNGSI RESPONS ERROR
// =====================================

function sendError(res, status, message) {
  return res.status(status).json({
    success: false,
    message
  });
}

// =====================================
// FUNGSI MEMBACA CSV
// =====================================

function parseCSV(text) {
  const lines = [];
  let row = [];
  let value = '';
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const next = text[i + 1];

    if (char === '"' && quoted && next === '"') {
      value += '"';
      i++;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === ',' && !quoted) {
      row.push(value.trim());
      value = '';
    } else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && next === '\n') i++;

      row.push(value.trim());

      if (row.some(item => item !== '')) {
        lines.push(row);
      }

      row = [];
      value = '';
    } else {
      value += char;
    }
  }

  row.push(value.trim());

  if (row.some(item => item !== '')) {
    lines.push(row);
  }

  if (lines.length < 2) {
    throw new Error('File CSV tidak memiliki data produk.');
  }

  const headers = lines[0].map(header =>
    header.trim().toLowerCase()
  );

  return lines.slice(1).map(columns => {
    const item = {};

    headers.forEach((header, index) => {
      item[header] = columns[index] ?? '';
    });

    return item;
  });
}

// =====================================
// FUNGSI MEMBACA JSON
// =====================================

function parseJSON(text) {
  const data = JSON.parse(text);

  if (Array.isArray(data)) {
    return data;
  }

  if (Array.isArray(data.products)) {
    return data.products;
  }

  if (Array.isArray(data.data)) {
    return data.data;
  }

  throw new Error(
    'Format JSON harus berupa array produk atau memiliki properti products/data.'
  );
}

// =====================================
// FUNGSI MEMBACA EXCEL
// =====================================

function parseExcel(buffer) {
  const workbook = XLSX.read(buffer, {
    type: 'buffer'
  });

  const firstSheet = workbook.Sheets[
    workbook.SheetNames[0]
  ];

  if (!firstSheet) {
    throw new Error('Sheet Excel tidak ditemukan.');
  }

  return XLSX.utils.sheet_to_json(firstSheet, {
    defval: ''
  });
}

// =====================================
// FUNGSI MEMBACA XML
// =====================================

function parseXML(text) {
  const parsed = xmlParser.parse(text);

  const products =
    parsed.products?.product ||
    parsed.data?.product ||
    parsed.product;

  if (!products) {
    throw new Error(
      'Format XML tidak memiliki elemen product.'
    );
  }

  return Array.isArray(products)
    ? products
    : [products];
}

// =====================================
// FUNGSI MEMILIH PARSER
// =====================================

function parseImportFile(file, method) {
  if (!file || !file.buffer) {
    throw new Error('File import belum dipilih.');
  }

  const text = file.buffer.toString('utf8');

  switch (method) {
    case 'csv':
      return parseCSV(text);

    case 'excel':
      return parseExcel(file.buffer);

    case 'json':
      return parseJSON(text);

    case 'xml':
      return parseXML(text);

    default:
      throw new Error('Metode import tidak didukung.');
  }
  }

// =====================================
// NORMALISASI NAMA KOLOM
// =====================================

function getField(row, aliases) {
  for (const alias of aliases) {
    const key = alias.toLowerCase();

    if (
      row[key] !== undefined &&
      row[key] !== null &&
      String(row[key]).trim() !== ''
    ) {
      return row[key];
    }
  }

  return null;
}

function toNumber(value, defaultValue = null) {
  if (value === null || value === undefined || value === '') {
    return defaultValue;
  }

  const number = Number(
    String(value).replace(/[^\d.-]/g, '')
  );

  return Number.isFinite(number) ? number : NaN;
}

// =====================================
// NORMALISASI DATA PRODUK
// =====================================

function normalizeProduct(row, sourceType) {
  const productCode = getField(row, [
    'product_code',
    'kode_produk',
    'code',
    'sku'
  ]);

  const productName = getField(row, [
    'product_name',
    'nama_produk',
    'name',
    'product'
  ]);

  const serviceCode = getField(row, [
    'service_code',
    'kode_layanan',
    'service'
  ]);

  const costPrice = toNumber(
    getField(row, [
      'cost_price',
      'harga_modal',
      'price',
      'buy_price'
    ]),
    0
  );

  const sellingPrice = toNumber(
    getField(row, [
      'selling_price',
      'harga_jual',
      'sell_price'
    ])
  );

  const nominal = toNumber(
    getField(row, ['nominal', 'denom']),
    null
  );

  const stockQuantity = toNumber(
    getField(row, [
      'stock_quantity',
      'stok',
      'stock'
    ]),
    null
  );

  const weightGram = toNumber(
    getField(row, [
      'weight_gram',
      'berat_gram',
      'weight'
    ]),
    null
  );

  const productType = String(
    getField(row, [
      'product_type',
      'jenis_produk',
      'type'
    ]) || 'digital'
  ).toLowerCase();

  const sourceProductCode = getField(row, [
    'source_product_code',
    'kode_produk_sumber',
    'provider_code',
    'supplier_code'
  ]);

  const sourceProductName = getField(row, [
    'source_product_name',
    'nama_produk_sumber'
  ]);

  return {
    product_code: productCode
      ? String(productCode).trim()
      : '',

    product_name: productName
      ? String(productName).trim()
      : '',

    service_code: serviceCode
      ? String(serviceCode).trim()
      : '',

    product_type: productType,

    cost_price: costPrice,

    selling_price: sellingPrice,

    nominal,

    stock_quantity: stockQuantity,

    weight_gram: weightGram,

    sku: getField(row, ['sku'])
      ? String(getField(row, ['sku'])).trim()
      : null,

    source_product_code: sourceProductCode
      ? String(sourceProductCode).trim()
      : null,

    source_product_name: sourceProductName
      ? String(sourceProductName).trim()
      : null,

    source_type: sourceType,

    status: 'inactive'
  };
}

// =====================================
// VALIDASI PRODUK
// =====================================

function validateProduct(product) {
  const errors = [];

  if (!product.product_code) {
    errors.push('Kode produk wajib diisi.');
  }

  if (!product.product_name) {
    errors.push('Nama produk wajib diisi.');
  }

  if (!product.service_code) {
    errors.push('Kode layanan wajib diisi.');
  }

  if (!PRODUCT_TYPES.includes(product.product_type)) {
    errors.push('Jenis produk tidak valid.');
  }

  if (
    !Number.isFinite(product.cost_price) ||
    product.cost_price < 0
  ) {
    errors.push('Harga modal tidak valid.');
  }

  if (
    !Number.isFinite(product.selling_price) ||
    product.selling_price < 0
  ) {
    errors.push('Harga jual tidak valid.');
  }

  if (
    product.nominal !== null &&
    (!Number.isFinite(product.nominal) ||
      product.nominal < 0)
  ) {
    errors.push('Nominal tidak valid.');
  }

  if (
    product.stock_quantity !== null &&
    (!Number.isInteger(product.stock_quantity) ||
      product.stock_quantity < 0)
  ) {
    errors.push('Jumlah stok tidak valid.');
  }

  if (
    product.weight_gram !== null &&
    (!Number.isInteger(product.weight_gram) ||
      product.weight_gram < 0)
  ) {
    errors.push('Berat produk tidak valid.');
  }

  if (
    product.product_type === 'physical' &&
    product.stock_quantity === null
  ) {
    errors.push('Produk fisik wajib memiliki informasi stok.');
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

// =====================================
// PEMERIKSAAN LAYANAN
// =====================================

async function getValidServices(supabase, products) {
  const serviceCodes = [
    ...new Set(
      products
        .map(product => product.service_code)
        .filter(Boolean)
    )
  ];

  if (serviceCodes.length === 0) {
    return new Set();
  }

  const { data, error } = await supabase
    .from('cc_services')
    .select('service_code')
    .in('service_code', serviceCodes);

  if (error) {
    throw new Error(
      'Gagal memeriksa layanan: ' + error.message
    );
  }

  return new Set(
    (data || []).map(item => item.service_code)
  );
}

// =====================================
// PEMERIKSAAN KODE PRODUK DUPLIKAT
// =====================================

async function getExistingProductCodes(supabase, products) {
  const productCodes = [
    ...new Set(
      products
        .map(product => product.product_code)
        .filter(Boolean)
    )
  ];

  if (productCodes.length === 0) {
    return new Set();
  }

  const { data, error } = await supabase
    .from('cc_products')
    .select('product_code')
    .in('product_code', productCodes);

  if (error) {
    throw new Error(
      'Gagal memeriksa produk yang sudah ada: ' +
      error.message
    );
  }

  return new Set(
    (data || []).map(item => item.product_code)
  );
}

// =====================================
// PEMERIKSAAN DUPLIKAT DALAM FILE
// =====================================

function findDuplicateCodes(products) {
  const seen = new Set();
  const duplicates = new Set();

  for (const product of products) {
    const code = product.product_code;

    if (!code) continue;

    if (seen.has(code)) {
      duplicates.add(code);
    } else {
      seen.add(code);
    }
  }

  return duplicates;
}

// =====================================
// VALIDASI SELURUH DATA IMPORT
// =====================================

async function validateImportProducts(
  supabase,
  products
) {
  const validServices = await getValidServices(
    supabase,
    products
  );

  const existingCodes = await getExistingProductCodes(
    supabase,
    products
  );

  const duplicateCodes = findDuplicateCodes(products);

  return products.map(product => {
    const validation = validateProduct(product);
    const errors = [...validation.errors];

    if (
      product.service_code &&
      !validServices.has(product.service_code)
    ) {
      errors.push(
        'Kode layanan tidak ditemukan di cc_services.'
      );
    }

    if (
      product.product_code &&
      existingCodes.has(product.product_code)
    ) {
      errors.push(
        'Kode produk sudah terdaftar di cc_products.'
      );
    }

    if (
      product.product_code &&
      duplicateCodes.has(product.product_code)
    ) {
      errors.push(
        'Kode produk muncul lebih dari sekali dalam file import.'
      );
    }

    return {
      ...product,
      valid: errors.length === 0,
      errors
    };
  });
    }

// =====================================
// API DAFTAR PROVIDER DAN SUPPLIER
// =====================================

async function getImportSources(supabase, res) {
  // Ambil daftar provider
  const { data: providers, error: providerError } =
    await supabase
      .from('cc_providers')
      .select(`
        id,
        provider_code,
        provider_name,
        provider_type,
        status
      `)
      .order('provider_name', { ascending: true });

  if (providerError) {
    return sendError(
      res,
      500,
      'Gagal mengambil daftar provider.',
      providerError.message
    );
  }

  // Ambil daftar supplier
  const { data: suppliers, error: supplierError } =
    await supabase
      .from('cc_suppliers')
      .select(`
        id,
        supplier_code,
        supplier_name,
        supplier_type,
        status
      `)
      .order('supplier_name', { ascending: true });

  if (supplierError) {
    return sendError(
      res,
      500,
      'Gagal mengambil daftar supplier.',
      supplierError.message
    );
  }

  return res.status(200).json({
    success: true,

    providers: providers || [],

    suppliers: suppliers || []
  });
        }

// =====================================
// API PREVIEW IMPORT
// =====================================

async function previewImport(req, res, supabase) {
  try {
    const upload = multer({
      storage: multer.memoryStorage(),
      limits: {
        fileSize: 5 * 1024 * 1024,
        files: 1
      }
    }).single('file');

    await new Promise((resolve, reject) => {
      upload(req, res, error => {
        if (error) reject(error);
        else resolve();
      });
    });

    const sourceType = String(
      req.body.source_type || ''
    ).toLowerCase();

    const importMethod = String(
      req.body.import_method || ''
    ).toLowerCase();

    if (!SOURCE_TYPES.includes(sourceType)) {
      return sendError(
        res,
        400,
        'Jenis sumber produk tidak valid.'
      );
    }

    if (!IMPORT_METHODS.includes(importMethod)) {
      return sendError(
        res,
        400,
        'Metode import tidak valid.'
      );
    }

    if (!req.file) {
      return sendError(
        res,
        400,
        'Silakan pilih file import terlebih dahulu.'
      );
    }

    const rawProducts = parseImportFile(
      req.file,
      importMethod
    );

    if (!Array.isArray(rawProducts) || rawProducts.length === 0) {
      return sendError(
        res,
        400,
        'File tidak berisi data produk.'
      );
    }

    if (rawProducts.length > MAX_ROWS) {
      return sendError(
        res,
        400,
        `Maksimal ${MAX_ROWS} produk dalam satu import.`
      );
    }

    const normalizedProducts = rawProducts.map(row =>
      normalizeProduct(row, sourceType)
    );

    const previewProducts = await validateImportProducts(
      supabase,
      normalizedProducts
    );

    const validCount = previewProducts.filter(
      product => product.valid
    ).length;

    const invalidCount = previewProducts.length - validCount;

    return res.status(200).json({
      success: true,
      message: 'Preview import berhasil diproses.',

      summary: {
        total_products: previewProducts.length,
        valid_products: validCount,
        invalid_products: invalidCount
      },

      products: previewProducts
    });

  } catch (error) {
    console.error('PREVIEW IMPORT ERROR:', error);

    return sendError(
      res,
      500,
      'Gagal memproses preview import.',
      error.message
    );
  }
}

// =====================================
// API COMMIT IMPORT
// =====================================

async function commitImport(req, res, supabase) {
  const batchId = crypto.randomUUID();

  let logCreated = false;

  const sourceType = String(
    req.body?.source_type || ''
  ).toLowerCase();

  const sourceId = req.body?.source_id || null;

  const products = req.body?.products;

  const summary = {
    total_products: Array.isArray(products)
      ? products.length
      : 0,
    imported_products: 0,
    skipped_products: 0,
    failed_products: 0
  };

  try {
    if (!SOURCE_TYPES.includes(sourceType)) {
      return sendError(
        res,
        400,
        'Jenis sumber produk tidak valid.'
      );
    }

    if (!Array.isArray(products) || products.length === 0) {
      return sendError(
        res,
        400,
        'Tidak ada produk untuk diimpor.'
      );
    }

    if (products.length > MAX_ROWS) {
      return sendError(
        res,
        400,
        `Maksimal ${MAX_ROWS} produk dalam satu import.`
      );
    }

    const sourceTable =
      sourceType === 'provider'
        ? 'cc_providers'
        : sourceType === 'supplier'
          ? 'cc_suppliers'
          : null;

    const sourceColumn =
      sourceType === 'provider'
        ? 'provider_id'
        : sourceType === 'supplier'
          ? 'supplier_id'
          : null;

    // Periksa sumber jika provider atau supplier
    if (sourceTable) {
      if (!sourceId) {
        return sendError(
          res,
          400,
          'Provider atau supplier belum dipilih.'
        );
      }

      const { data: source, error: sourceError } =
        await supabase
          .from(sourceTable)
          .select('id')
          .eq('id', sourceId)
          .maybeSingle();

      if (sourceError || !source) {
        return sendError(
          res,
          400,
          'Provider atau supplier tidak ditemukan.'
        );
      }
    }

    // Buat catatan batch import
    const { error: logError } = await supabase
      .from('cc_product_import_logs')
      .insert({
        import_batch_id: batchId,
        source_type: sourceType,
        source_name: sourceId,
        import_method: 'manual',
        total_products: products.length,
        imported_products: 0,
        skipped_products: 0,
        failed_products: 0,
        status: 'processing',
        started_at: new Date().toISOString()
      });

    if (logError) {
      throw new Error(
        'Gagal membuat log import: ' + logError.message
      );
    }

    logCreated = true;

    // Periksa ulang semua produk sebelum disimpan
    const normalizedProducts = products.map(product =>
      normalizeProduct(product, sourceType)
    );

    const checkedProducts = await validateImportProducts(
      supabase,
      normalizedProducts
    );

    for (let i = 0; i < checkedProducts.length; i++) {
      const product = checkedProducts[i];

      if (!product.valid) {
        summary.skipped_products++;
        continue;
      }

      // Simpan produk utama
      const productData = {
        product_code: product.product_code,
        product_name: product.product_name,
        service_code: product.service_code,
        product_type: product.product_type,
        description: null,
        nominal: product.nominal,
        cost_price: product.cost_price,
        selling_price: product.selling_price,
        stock_quantity: product.stock_quantity,
        sku: product.sku,
        weight_gram: product.weight_gram,
        source_type: sourceType,
        status: 'inactive',
        sort_order: i + 1,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };

      const { data: savedProduct, error: productError } =
        await supabase
          .from('cc_products')
          .insert(productData)
          .select('id')
          .single();

      if (productError || !savedProduct) {
        summary.failed_products++;
        continue;
      }

      // Simpan hubungan produk dengan sumbernya
      if (sourceColumn && sourceId) {
        const sourceData = {
          product_id: savedProduct.id,
          [sourceColumn]: sourceId,
          source_product_code:
            product.source_product_code || product.product_code,
          source_product_name:
            product.source_product_name || product.product_name,
          cost_price: product.cost_price,
          stock_available: product.stock_quantity,
          is_primary: true,
          status: 'inactive',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        };

        const { error: mappingError } = await supabase
          .from('cc_product_sources')
          .insert(sourceData);

        if (mappingError) {
          // Hapus produk utama jika mapping sumber gagal
          await supabase
            .from('cc_products')
            .delete()
            .eq('id', savedProduct.id);

          summary.failed_products++;
          continue;
        }
      }

      summary.imported_products++;
    }

    const finalStatus =
      summary.failed_products > 0
        ? (
            summary.imported_products > 0 ||
            summary.skipped_products > 0
              ? 'partial'
              : 'failed'
          )
        : (
            summary.imported_products > 0
              ? 'success'
              : 'failed'
          );

    // Perbarui log batch
    const { error: updateLogError } = await supabase
      .from('cc_product_import_logs')
      .update({
        imported_products: summary.imported_products,
        skipped_products: summary.skipped_products,
        failed_products: summary.failed_products,
        status: finalStatus,
        completed_at: new Date().toISOString()
      })
      .eq('import_batch_id', batchId);

    if (updateLogError) {
      console.error('UPDATE IMPORT LOG ERROR:', updateLogError);
    }

    await writeControlCenterLog(
      'PRODUCT_IMPORT',
      `Import ${sourceType}: ${summary.imported_products} produk berhasil.`,
      {
        import_batch_id: batchId,
        ...summary,
        status: finalStatus
      }
    );

    return res.status(200).json({
      success: summary.imported_products > 0,
      message: 'Proses import selesai.',
      import_batch_id: batchId,
      status: finalStatus,
      summary
    });

  } catch (error) {
    console.error('COMMIT IMPORT ERROR:', error);

    if (logCreated) {
      await supabase
        .from('cc_product_import_logs')
        .update({
          imported_products: summary.imported_products,
          skipped_products: summary.skipped_products,
          failed_products: summary.failed_products,
          status: 'failed',
          completed_at: new Date().toISOString(),
          error_details: {
            message: error.message
          }
        })
        .eq('import_batch_id', batchId);
    }

    return sendError(
      res,
      500,
      'Proses import gagal.',
      error.message
    );
  }
      }

// =====================================
// API RIWAYAT IMPORT
// =====================================

async function getImportHistory(supabase, res) {
  try {
    const { data, error } = await supabase
      .from('cc_product_import_logs')
      .select(`
        id,
        import_batch_id,
        source_type,
        source_name,
        import_method,
        total_products,
        imported_products,
        skipped_products,
        failed_products,
        status,
        error_details,
        started_at,
        completed_at,
        created_at
      `)
      .order('created_at', {
        ascending: false
      })
      .limit(50);

    if (error) {
      return sendError(
        res,
        500,
        'Gagal mengambil riwayat import.',
        error.message
      );
    }

    return res.status(200).json({
      success: true,
      total: (data || []).length,
      history: data || []
    });

  } catch (error) {
    console.error('IMPORT HISTORY ERROR:', error);

    return sendError(
      res,
      500,
      'Terjadi kesalahan saat mengambil riwayat import.',
      error.message
    );
  }
}

// =====================================
// HANDLER UTAMA PRODUCT IMPORT
// =====================================

export default async function controlCenterProductImport(
  req,
  res
) {
  return controlCenterAuth(req, res, async () => {
    try {
      // Periksa konfigurasi Supabase
      const supabaseUrl = process.env.SUPABASE_URL;
      const supabaseKey =
        process.env.SUPABASE_SERVICE_ROLE_KEY;

      if (!supabaseUrl || !supabaseKey) {
        return sendError(
          res,
          500,
          'Konfigurasi Supabase belum lengkap.'
        );
      }

      const supabase = createClient(
        supabaseUrl,
        supabaseKey
      );

      // Ambil endpoint tanpa query string
      const pathname = req.originalUrl
        .split('?')[0]
        .replace(/\/+$/, '');

      const method = req.method.toUpperCase();

      // =================================
      // GET DAFTAR PROVIDER DAN SUPPLIER
      // GET /api/cc-product-import/sources
      // =================================

      if (
        method === 'GET' &&
        pathname.endsWith('/sources')
      ) {
        return await getImportSources(
          supabase,
          res
        );
      }

      // =================================
      // GET RIWAYAT IMPORT
      // GET /api/cc-product-import/history
      // =================================

      if (
        method === 'GET' &&
        pathname.endsWith('/history')
      ) {
        return await getImportHistory(
          supabase,
          res
        );
      }

      // =================================
      // POST PREVIEW IMPORT
      // POST /api/cc-product-import/preview
      // =================================

      if (
        method === 'POST' &&
        pathname.endsWith('/preview')
      ) {
        return await previewImport(
          req,
          res,
          supabase
        );
      }

      // =================================
      // POST COMMIT IMPORT
      // POST /api/cc-product-import/commit
      // =================================

      if (
        method === 'POST' &&
        pathname.endsWith('/commit')
      ) {
        return await commitImport(
          req,
          res,
          supabase
        );
      }

      return sendError(
        res,
        404,
        'Endpoint import tidak ditemukan.'
      );

    } catch (error) {
      console.error(
        'CONTROL CENTER PRODUCT IMPORT ERROR:',
        error
      );

      return sendError(
        res,
        500,
        'Terjadi kesalahan pada sistem import.',
        error.message
      );
    }
  });
    }
