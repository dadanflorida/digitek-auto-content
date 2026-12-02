import crypto from 'crypto';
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
// RESPONS ERROR
// =====================================

function sendError(res, status, message, detail = null) {
  return res.status(status).json({
    success: false,
    message,
    ...(detail ? { detail } : {})
  });
}

// =====================================
// KLIEN SUPABASE
// =====================================

function getSupabase() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !key) {
    throw new Error(
      'Konfigurasi Supabase belum lengkap.'
    );
  }

  return createClient(url, key);
}

// =====================================
// NORMALISASI PATH
// =====================================

function getEndpointPath(req) {
  return (
    req.originalUrl
      .split('?')[0]
      .replace(/\/+$/, '') || '/'
  );
}

// ==========================================
// BAGIAN 2 — PARSING FILE IMPORT
// ==========================================

function parseCSV(buffer) {
  const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
  const workbook = XLSX.read(text, {
    type: 'string',
    raw: false
  });

  const sheet = workbook.Sheets[workbook.SheetNames[0]];

  if (!sheet) {
    throw new Error('File CSV tidak memiliki data.');
  }

  return XLSX.utils.sheet_to_json(sheet, {
    defval: '',
    raw: false
  });
}

function parseExcel(buffer) {
  const workbook = XLSX.read(buffer, {
    type: 'buffer',
    cellDates: false
  });

  const sheet = workbook.Sheets[workbook.SheetNames[0]];

  if (!sheet) {
    throw new Error('File Excel tidak memiliki worksheet.');
  }

  return XLSX.utils.sheet_to_json(sheet, {
    defval: '',
    raw: false
  });
}

function parseJSON(buffer) {
  const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
  const parsed = JSON.parse(text);

  if (Array.isArray(parsed)) {
    return parsed;
  }

  if (parsed && Array.isArray(parsed.products)) {
    return parsed.products;
  }

  if (parsed && Array.isArray(parsed.data)) {
    return parsed.data;
  }

  throw new Error(
    'Format JSON tidak valid. Gunakan array produk atau properti products/data.'
  );
}

function parseXML(buffer) {
  const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
  const parsed = xmlParser.parse(text);

  let products = parsed.products?.product;

  if (!products) {
    products = parsed.products?.item;
  }

  if (!products) {
    products = parsed.product;
  }

  if (!products) {
    products = parsed.item;
  }

  if (!products) {
    throw new Error(
      'Data produk tidak ditemukan dalam struktur XML.'
    );
  }

  return Array.isArray(products) ? products : [products];
}

function parseImportFile(buffer, method) {
  if (!buffer || !Buffer.isBuffer(buffer)) {
    throw new Error('File import tidak ditemukan.');
  }

  let products;

  switch (method) {
    case 'csv':
      products = parseCSV(buffer);
      break;

    case 'excel':
      products = parseExcel(buffer);
      break;

    case 'json':
      products = parseJSON(buffer);
      break;

    case 'xml':
      products = parseXML(buffer);
      break;

    default:
      throw new Error('Metode import belum didukung.');
  }

  if (!Array.isArray(products)) {
    throw new Error('Data produk harus berbentuk daftar.');
  }

  if (products.length === 0) {
    throw new Error('File tidak berisi data produk.');
  }

  if (products.length > MAX_ROWS) {
    throw new Error(
      `Maksimal ${MAX_ROWS} produk dalam satu proses import.`
    );
  }

  return products;
}


// ==========================================
// NORMALISASI DATA PRODUK
// ==========================================

function getField(row, names) {
  for (const name of names) {
    const key = Object.keys(row).find(
      item => item.toLowerCase().trim() === name.toLowerCase()
    );

    if (key !== undefined && row[key] !== null) {
      return row[key];
    }
  }

  return '';
}

function normalizeProduct(row) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) {
    return {
      product_code: '',
      product_name: '',
      service_code: '',
      description: '',
      nominal: null,
      cost_price: 0,
      selling_price: 0,
      product_type: 'digital',
      stock_quantity: null,
      sku: null,
      weight_gram: null,
      status: 'inactive',
      sort_order: 0
    };
  }

  const productCode = String(
    getField(row, ['product_code', 'kode_produk', 'kode', 'code'])
  ).trim();

  const productName = String(
    getField(row, ['product_name', 'nama_produk', 'nama', 'name'])
  ).trim();

  const serviceCode = String(
    getField(row, ['service_code', 'kode_layanan', 'service'])
  ).trim();

  const description = String(
    getField(row, ['description', 'deskripsi', 'keterangan'])
  ).trim();

  const nominalValue = getField(
    row,
    ['nominal', 'denomination']
  );

  const costValue = getField(
    row,
    ['cost_price', 'harga_modal', 'modal']
  );

  const sellingValue = getField(
    row,
    ['selling_price', 'harga_jual', 'harga']
  );

  const stockValue = getField(
    row,
    ['stock_quantity', 'stok', 'stock']
  );

  const weightValue = getField(
    row,
    ['weight_gram', 'berat_gram', 'berat']
  );

  const productType = String(
    getField(row, ['product_type', 'tipe_produk', 'tipe']) || 'digital'
  ).trim().toLowerCase();

  const status = 'inactive';

  const sku = String(
    getField(row, ['sku'])
  ).trim();

  const sortValue = getField(
    row,
    ['sort_order', 'urutan', 'sort']
  );

    function toNumber(value, fallback = 0) {
    if (
      value === '' ||
      value === null ||
      value === undefined
    ) {
      return fallback;
    }

    let text = String(value)
      .trim()
      .replace(/[^\d,.-]/g, '');

    if (!text) return fallback;

    const hasComma = text.includes(',');
    const hasDot = text.includes('.');

    if (hasComma && hasDot) {
      if (text.lastIndexOf(',') > text.lastIndexOf('.')) {
        text = text.replace(/\./g, '').replace(',', '.');
      } else {
        text = text.replace(/,/g, '');
      }
    } else if (hasComma) {
      text = text.replace(',', '.');
    } else if (hasDot) {
      if (/^\-?\d{1,3}(\.\d{3})+$/.test(text)) {
        text = text.replace(/\./g, '');
      }
    }

    const number = Number(text);

    return Number.isFinite(number) ? number : NaN;
  }

      const nominal = nominalValue === ''
    ? null
    : toNumber(nominalValue, null);

  const stockQuantity = stockValue === ''
    ? null
    : toNumber(stockValue, null);

  const weightGram = weightValue === ''
    ? null
    : toNumber(weightValue, null);

  return {
    product_code: productCode,
    product_name: productName,
    service_code: serviceCode,
    description,
    nominal,
    cost_price: toNumber(costValue, null),
    selling_price: toNumber(sellingValue, null),
    product_type: productType,
    stock_quantity: stockQuantity,
    sku: sku || null,
    weight_gram: weightGram,
    status,
    sort_order: toNumber(sortValue)
  };
    }
// ==========================================
// BAGIAN 3 — VALIDASI PRODUK
// ==========================================

async function validateImportProducts(products) {
  const supabase = getSupabase();

  if (!Array.isArray(products) || products.length === 0) {
    throw new Error('Tidak ada produk untuk divalidasi.');
  }

  // Ambil daftar service_code yang tersedia
  const { data: services, error: serviceError } = await supabase
    .from('cc_services')
    .select('service_code');

  if (serviceError) {
    throw new Error(
      'Gagal mengambil daftar layanan: ' + serviceError.message
    );
  }

  const validServices = new Set(
    (services || []).map(item => item.service_code)
  );

  const seenCodes = new Set();

  const results = [];

  for (let index = 0; index < products.length; index++) {
    const product = normalizeProduct(products[index]);
    const errors = [];

    // Kode produk
    if (!product.product_code) {
      errors.push('Kode produk wajib diisi.');
    } else if (product.product_code.length > 100) {
      errors.push('Kode produk maksimal 100 karakter.');
    }

    // Nama produk
    if (!product.product_name) {
      errors.push('Nama produk wajib diisi.');
    } else if (product.product_name.length > 200) {
      errors.push('Nama produk maksimal 200 karakter.');
    }

    // Kode layanan
    if (!product.service_code) {
      errors.push('Service code wajib diisi.');
    } else if (!validServices.has(product.service_code)) {
      errors.push(
        `Service code "${product.service_code}" tidak ditemukan.`
      );
    }

    // Duplikasi kode dalam file yang sama
    if (product.product_code) {
      if (seenCodes.has(product.product_code)) {
        errors.push('Kode produk duplikat dalam file import.');
      } else {
        seenCodes.add(product.product_code);
      }
    }

    // Harga modal
    if (
      !Number.isFinite(product.cost_price) ||
      product.cost_price < 0
    ) {
      errors.push('Harga modal tidak valid.');
    }

    // Harga jual
    if (
      !Number.isFinite(product.selling_price) ||
      product.selling_price < 0
    ) {
      errors.push('Harga jual tidak valid.');
    }

    // Nominal
    if (
      product.nominal !== null &&
      (
        !Number.isFinite(product.nominal) ||
        product.nominal < 0
      )
    ) {
      errors.push('Nominal tidak valid.');
    }

    // Jenis produk
    if (!PRODUCT_TYPES.includes(product.product_type)) {
      errors.push('Jenis produk tidak dikenal.');
    }

    // Status produk
    if (!['active', 'inactive'].includes(product.status)) {
      errors.push('Status produk harus active atau inactive.');
    }

    // Stok
    if (
      product.stock_quantity !== null &&
      (
        !Number.isInteger(product.stock_quantity) ||
        product.stock_quantity < 0
      )
    ) {
      errors.push('Jumlah stok harus berupa bilangan bulat >= 0.');
    }

    // Berat
    if (
      product.weight_gram !== null &&
      (
        !Number.isInteger(product.weight_gram) ||
        product.weight_gram < 0
      )
    ) {
      errors.push('Berat produk harus berupa bilangan bulat >= 0.');
    }

    // Urutan
    if (
      !Number.isInteger(product.sort_order) ||
      product.sort_order < 0
    ) {
      errors.push('Sort order harus berupa bilangan bulat >= 0.');
    }

    results.push({
      row: index + 1,
      ...product,
      valid: errors.length === 0,
      errors
    });
  }

  const validCount = results.filter(item => item.valid).length;
  const invalidCount = results.length - validCount;

  return {
    products: results,
    summary: {
      total: results.length,
      valid: validCount,
      invalid: invalidCount
    }
  };
    }

// ==========================================
// BAGIAN 4 — SUMBER PRODUK
// ==========================================

async function getImportSources() {
  const supabase = getSupabase();

  const [providerResult, supplierResult] = await Promise.all([
    supabase
      .from('cc_providers')
      .select(`
        id,
        provider_code,
        provider_name,
        provider_type,
        status
      `)
      .order('provider_name', { ascending: true }),

    supabase
      .from('cc_suppliers')
      .select(`
        id,
        supplier_code,
        supplier_name,
        supplier_type,
        status
      `)
      .order('supplier_name', { ascending: true })
  ]);

  if (providerResult.error) {
    throw new Error(
      'Gagal mengambil data provider: ' +
      providerResult.error.message
    );
  }

  if (supplierResult.error) {
    throw new Error(
      'Gagal mengambil data supplier: ' +
      supplierResult.error.message
    );
  }

  return {
    providers: providerResult.data || [],
    suppliers: supplierResult.data || []
  };
}


// ==========================================
// VALIDASI SUMBER IMPORT
// ==========================================

async function validateImportSource(sourceType, sourceId) {
  const supabase = getSupabase();

  if (!SOURCE_TYPES.includes(sourceType)) {
    throw new Error('Jenis sumber import tidak valid.');
  }

  // Produk internal tidak membutuhkan provider/supplier
  if (sourceType === 'internal') {
    return {
      source_type: 'internal',
      source_id: null,
      source_name: 'Internal DIGITEK'
    };
  }

  if (!sourceId) {
    throw new Error(
      'Silakan pilih provider atau supplier terlebih dahulu.'
    );
  }

  if (sourceType === 'provider') {
    const { data, error } = await supabase
      .from('cc_providers')
      .select('id, provider_code, provider_name, status')
      .eq('id', sourceId)
      .maybeSingle();

    if (error) {
      throw new Error(
        'Gagal memeriksa provider: ' + error.message
      );
    }

    if (!data) {
      throw new Error('Provider tidak ditemukan.');
    }

    if (data.status !== 'active') {
      throw new Error('Provider sedang tidak aktif.');
    }

    return {
      source_type: 'provider',
      source_id: data.id,
      source_name: data.provider_name
    };
  }

  if (sourceType === 'supplier') {
    const { data, error } = await supabase
      .from('cc_suppliers')
      .select('id, supplier_code, supplier_name, status')
      .eq('id', sourceId)
      .maybeSingle();

    if (error) {
      throw new Error(
        'Gagal memeriksa supplier: ' + error.message
      );
    }

    if (!data) {
      throw new Error('Supplier tidak ditemukan.');
    }

    if (data.status !== 'active') {
      throw new Error('Supplier sedang tidak aktif.');
    }

    return {
      source_type: 'supplier',
      source_id: data.id,
      source_name: data.supplier_name
    };
  }

  throw new Error('Sumber import tidak dikenali.');
      }

// ==========================================
// BAGIAN 5 — PREVIEW IMPORT
// ==========================================

async function previewImport(req, res) {
  try {
    const sourceType = String(
      req.body.source_type || ''
    ).trim().toLowerCase();

    const importMethod = String(
      req.body.import_method || ''
    ).trim().toLowerCase();

    const sourceId = String(
      req.body.source_id || ''
    ).trim();

    // Periksa metode import
    if (!IMPORT_METHODS.includes(importMethod)) {
      return sendError(
        res,
        400,
        'Metode import tidak didukung.'
      );
    }

    // Periksa sumber produk
    const source = await validateImportSource(
      sourceType,
      sourceId
    );

    // Periksa file
    if (!req.file || !req.file.buffer) {
      return sendError(
        res,
        400,
        'Silakan pilih file untuk diimport.'
      );
    }

    // Periksa kesesuaian ekstensi file
const fileName = String(req.file.originalname || '');
const extension = fileName
  .split('.')
  .pop()
  .toLowerCase();

const allowedExtensions = {
  csv: ['csv'],
  excel: ['xls', 'xlsx'],
  json: ['json'],
  xml: ['xml']
};

if (
  !allowedExtensions[importMethod] ||
  !allowedExtensions[importMethod].includes(extension)
) {
  return sendError(
    res,
    400,
    'Ekstensi file tidak sesuai dengan metode import yang dipilih.'
  );
}

    // Periksa tanda tangan file Excel
if (importMethod === 'excel') {
  const isXLSX = req.file.buffer
    .subarray(0, 4)
    .equals(Buffer.from([0x50, 0x4B, 0x03, 0x04]));

  const isXLS = req.file.buffer
    .subarray(0, 8)
    .equals(Buffer.from([
      0xD0, 0xCF, 0x11, 0xE0,
      0xA1, 0xB1, 0x1A, 0xE1
    ]));

  const validExcel =
    (extension === 'xlsx' && isXLSX) ||
    (extension === 'xls' && isXLS);

  if (!validExcel) {
    return sendError(
      res,
      400,
      'Isi file tidak sesuai dengan format Excel yang dipilih.'
    );
  }
}

    // Baca file
    const rawProducts = parseImportFile(
      req.file.buffer,
      importMethod
    );

    // Validasi produk
    const validation = await validateImportProducts(
      rawProducts
    );

    // Siapkan hasil preview
    return res.status(200).json({
      success: true,
      message: 'Preview import berhasil dibuat.',
      source,
      import_method: importMethod,
      summary: validation.summary,
      products: validation.products
    });

  } catch (error) {
    console.error('PRODUCT IMPORT PREVIEW ERROR:', error);

    return sendError(
      res,
      400,
      error.message || 'Gagal membuat preview import.'
    );
  }
  }

// ==========================================
// BAGIAN 6 — COMMIT IMPORT
// ==========================================

async function commitImport(req, res) {

  const startedAt = new Date().toISOString();
  const batchId = crypto.randomUUID();

  let imported = 0;
  let skipped = 0;
  let failed = 0;

  const errorDetails = [];

  try {
    const supabase = getSupabase();
    const sourceType = String(
      req.body.source_type || ''
    ).trim().toLowerCase();

    const importMethod = String(
      req.body.import_method || ''
    ).trim().toLowerCase();

    const sourceId = String(
      req.body.source_id || ''
    ).trim();

    const products = req.body.products;

    // Periksa metode import
    if (!IMPORT_METHODS.includes(importMethod)) {
      return sendError(
        res,
        400,
        'Metode import tidak didukung.'
      );
    }

    // Periksa sumber import
    const source = await validateImportSource(
      sourceType,
      sourceId
    );

    if (!Array.isArray(products) || products.length === 0) {
      return sendError(
        res,
        400,
        'Tidak ada produk untuk diproses.'
      );
    }

    if (products.length > MAX_ROWS) {
      return sendError(
        res,
        400,
        `Maksimal ${MAX_ROWS} produk dalam satu import.`
      );
    }

    // Validasi ulang seluruh data dari server
    const validation = await validateImportProducts(
      products
    );

    for (const product of validation.products) {

      // Produk tidak valid dilewati
      if (!product.valid) {
        skipped++;

        errorDetails.push({
          row: product.row,
          product_code: product.product_code,
          status: 'skipped',
          errors: product.errors
        });

        continue;
      }

      try {
        // Periksa apakah kode produk sudah ada
        const { data: existing, error: checkError } =
          await supabase
            .from('cc_products')
            .select('id')
            .eq('product_code', product.product_code)
            .maybeSingle();

        if (checkError) {
          throw new Error(checkError.message);
        }

        if (existing) {
          skipped++;

          errorDetails.push({
            row: product.row,
            product_code: product.product_code,
            status: 'skipped',
            errors: ['Kode produk sudah terdaftar.']
          });

          continue;
        }

        const now = new Date().toISOString();

        // Masukkan produk
        const productData = {
          product_code: product.product_code,
          product_name: product.product_name,
          service_code: product.service_code,
          description: product.description || null,
          nominal: product.nominal,
          selling_price: product.selling_price,
          cost_price: product.cost_price,
          product_type: product.product_type,
          stock_quantity: product.stock_quantity,
          sku: product.sku,
          weight_gram: product.weight_gram,
          source_type: sourceType,
          status: 'inactive',
          sort_order: product.sort_order,
          created_at: now,
          updated_at: now
        };

        const { data: insertedProduct, error: insertError } =
          await supabase
            .from('cc_products')
            .insert(productData)
            .select('id')
            .single();

        if (insertError) {
          throw new Error(insertError.message);
        }

        // Buat hubungan produk dengan sumbernya
        const sourceData = {
          product_id: insertedProduct.id,
          provider_id: sourceType === 'provider'
            ? source.source_id
            : null,
          supplier_id: sourceType === 'supplier'
            ? source.source_id
            : null,
          source_product_code: product.product_code,
          source_product_name: product.product_name,
          cost_price: product.cost_price,
          is_primary: true,
          status: 'active',
          created_at: now,
          updated_at: now
        };

        const { error: mappingError } = await supabase
          .from('cc_product_sources')
          .insert(sourceData);

        // Jika hubungan sumber gagal, hapus produk yang baru dibuat
if (mappingError) {
  const { error: deleteError } = await supabase
    .from('cc_products')
    .delete()
    .eq('id', insertedProduct.id);

  if (deleteError) {
    throw new Error(
      'Gagal menyimpan hubungan sumber produk: ' +
      mappingError.message +
      '. Produk baru juga gagal dihapus: ' +
      deleteError.message
    );
  }

  throw new Error(
    'Gagal menyimpan hubungan sumber produk: ' +
    mappingError.message +
    '. Produk baru berhasil dihapus.'
  );
}

        imported++;

      } catch (rowError) {
        failed++;

        errorDetails.push({
          row: product.row,
          product_code: product.product_code,
          status: 'failed',
          errors: [rowError.message]
        });
      }
    }

    // Tentukan status batch
    let batchStatus = 'success';

    if (failed > 0 || skipped > 0) {
      batchStatus = imported > 0 ? 'partial' : 'failed';
    }

    const completedAt = new Date().toISOString();

    // Simpan riwayat import
    const { error: logError } = await supabase
      .from('cc_product_import_logs')
      .insert({
        import_batch_id: batchId,
        source_type: sourceType,
        source_name: source.source_name,
        import_method: importMethod,
        total_count: products.length,
        imported_count: imported,
        skipped_count: skipped,
        failed_count: failed,
        status: batchStatus,
        error_details: errorDetails,
        started_at: startedAt,
        completed_at: completedAt,
        created_at: completedAt
      });

    if (logError) {
      console.error('IMPORT HISTORY ERROR:', logError);
    }

    // Catat aktivitas Control Center
try {
  await writeControlCenterLog({
    action: 'product_import',
    module: 'product_management',
    description: `Import ${imported} produk dari ${source.source_name}.`,
    metadata: {
      batch_id: batchId,
      source_type: sourceType,
      source_name: source.source_name,
      import_method: importMethod,
      total: products.length,
      imported,
      skipped,
      failed
    }
  });
} catch (logError) {
  console.error(
    'CONTROL CENTER LOG ERROR:',
    logError
  );
}

    return res.status(200).json({
      success: true,
      message: 'Proses import selesai.',
      batch_id: batchId,
      summary: {
        total: products.length,
        imported,
        skipped,
        failed,
        status: batchStatus
      },
      errors: errorDetails
    });

  } catch (error) {
    console.error('PRODUCT IMPORT COMMIT ERROR:', error);

    return sendError(
      res,
      400,
      error.message || 'Gagal memproses import produk.'
    );
  }
            }

// ==========================================
// BAGIAN 7 — RIWAYAT IMPORT
// ==========================================

async function getImportHistory(req, res) {
  try {
    const supabase = getSupabase();

    const { data, error } = await supabase
      .from('cc_product_import_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) {
      throw new Error(
        'Gagal mengambil riwayat import: ' + error.message
      );
    }

    return res.status(200).json({
      success: true,
      logs: data || []
    });

  } catch (error) {
    console.error('IMPORT HISTORY ERROR:', error);

    return sendError(
      res,
      500,
      error.message || 'Gagal mengambil riwayat import.'
    );
  }
}


// ==========================================
// BAGIAN 7 — ENDPOINT API
// ==========================================

async function controlCenterProductImport(req, res) {
  const endpoint = getEndpointPath(req);

  try {

    // GET — Daftar sumber import
    if (
      req.method === 'GET' &&
      endpoint.endsWith('/sources')
    ) {
      const sources = await getImportSources();

      return res.status(200).json({
        success: true,
        providers: sources.providers,
        suppliers: sources.suppliers
      });
    }

    // POST — Preview import
    if (
      req.method === 'POST' &&
      endpoint.endsWith('/preview')
    ) {
      return upload.single('file')(
        req,
        res,
        async (uploadError) => {
          if (uploadError) {
            return sendError(
              res,
              400,
              uploadError.message || 'Gagal mengunggah file.'
            );
          }

          await previewImport(req, res);
        }
      );
    }

    // POST — Commit import
    if (
      req.method === 'POST' &&
      endpoint.endsWith('/commit')
    ) {
      return await commitImport(req, res);
    }

    // GET — Riwayat import
    if (
      req.method === 'GET' &&
      endpoint.endsWith('/history')
    ) {
      return await getImportHistory(req, res);
    }

    return sendError(
      res,
      404,
      'Endpoint Product Import tidak ditemukan.'
    );

  } catch (error) {
    console.error('CONTROL CENTER PRODUCT IMPORT ERROR:', error);

    return sendError(
      res,
      500,
      error.message || 'Terjadi kesalahan pada Product Import.'
    );
  }
}


// ==========================================
// EXPORT HANDLER
// ==========================================

export default controlCenterProductImport;


