import express from 'express';
import path from 'path';
import {
  adminLogin,
  adminSession,
  adminLogout,
  requireAdmin,
  requireAdminOrCron,
  isAdminSessionValid
} from './handlers/admin-auth.js';

import bloggerBlogs from './handlers/blogger-blogs.js';
import bloggerCallback from './handlers/blogger-callback.js';
import bloggerLogin from './handlers/blogger-login.js';
import cron from './handlers/cron.js';
import cronPublish from './handlers/cron-publish.js';
import cronManual from './handlers/cron-manual.js';
import deleteArticle from './handlers/delete-article.js';
import generate from './handlers/generate.js';
import generateBanner from './handlers/generate-banner.js';
import listArticles from './handlers/list-articles.js';
import research from './handlers/research.js';
import researchPreview from './handlers/research-preview.js';
import keywordPool from './handlers/keyword-pool.js';
import saveArticle from './handlers/save-article.js';
import settings from './handlers/settings.js';
import updateArticle from './handlers/update-article.js';        
import terbitkan from './handlers/terbitkan.js';
import periksaPublikasi from './handlers/periksa-publikasi.js';
import terbitkanFacebook from './handlers/terbitkan-facebook.js';     
import tukarTokenFacebook from './handlers/tukar-token-facebook.js';
import cekFacebook from './handlers/cek-facebook.js';
import controlCenter from './handlers/control-center.js';
import controlCenterLogin from './handlers/control-center-login.js';       
import controlCenterLogout from './handlers/control-center-logout.js';
import controlCenterMonitor from './handlers/control-center-monitor.js';       
import controlCenterServices from './handlers/control-center-services.js';
import controlCenterRouting from './handlers/control-center-routing.js';
import controlCenterServers from './handlers/control-center-servers.js';
import controlCenterProducts from './handlers/control-center-products.js';             
import controlCenterPricing from './handlers/control-center-pricing.js';
import controlCenterTransactions from './handlers/control-center-transactions.js';
import controlCenterComplaints from './handlers/control-center-complaints.js';
import controlCenterLogs from './handlers/control-center-logs.js';
import controlCenterSettings from './handlers/control-center-settings.js';
import controlCenterSyncStore from './handlers/control-center-sync-store.js';
import controlCenterProductImport from './handlers/control-center-product-import.js';
import controlCenterProviders from './handlers/control-center-providers.js';
import controlCenterAuth from './handlers/control-center-auth.js';

const app = express();

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// HALAMAN LOGIN ADMINISTRATOR DAN STATUS SESI
app.get('/login.html', (req, res) => {
  res.sendFile(path.resolve('public/login.html'));
});
app.post('/api/admin-login', adminLogin);
app.get('/api/admin-session', adminSession);
app.post('/api/admin-logout', adminLogout);

// DASHBOARD: wajib memiliki sesi administrator
app.get('/', (req, res) => {
  if (!isAdminSessionValid(req)) return res.redirect('/login.html');
  res.sendFile(path.resolve('public/index.html'));
});
app.get('/index.html', (req, res) => {
  if (!isAdminSessionValid(req)) return res.redirect('/login.html');
  res.sendFile(path.resolve('public/index.html'));
});

// API ROUTES ADMINISTRATOR: satu sesi untuk seluruh menu
app.all('/api/blogger-blogs', requireAdmin, bloggerBlogs);
app.all('/api/blogger-callback', bloggerCallback);
app.all('/api/blogger-login', requireAdmin, bloggerLogin);

// Mesin otomatis tetap memakai CRON_SECRET
app.all('/api/cron', cron);
app.all('/api/cron-publish', cronPublish);

// Pemicu Cron manual dari dashboard memerlukan sesi admin
app.all('/api/cron-manual', requireAdmin, cronManual);

// API internal dashboard
app.all('/api/delete-article', requireAdmin, deleteArticle);
app.all('/api/generate', requireAdmin, generate);
app.all('/api/generate-banner', requireAdmin, generateBanner);
app.all('/api/list-articles', requireAdmin, listArticles);
app.all('/api/research', requireAdmin, research);
app.all('/api/research-preview', requireAdmin, researchPreview);
app.all('/api/keyword-pool', requireAdmin, keywordPool);
app.all('/api/save-article', requireAdmin, saveArticle);
app.all('/api/settings', requireAdmin, settings);
app.all('/api/update-article', requireAdmin, updateArticle);

// Endpoint publikasi dapat dipanggil admin atau mesin Cron yang memiliki CRON_SECRET
app.all('/api/terbitkan', requireAdminOrCron, terbitkan);
app.all('/api/periksa-publikasi', requireAdmin, periksaPublikasi);
app.all('/api/terbitkan-facebook', requireAdminOrCron, terbitkanFacebook);
app.all('/api/tukar-token-facebook', requireAdmin, tukarTokenFacebook);
app.all('/api/cek-facebook', requireAdmin, cekFacebook);

// Control Center tetap menggunakan autentikasinya sendiri
app.all('/api/cc', controlCenter);
app.all('/api/cc-login', controlCenterLogin);
app.all('/api/cc-logout', controlCenterLogout);
app.all('/api/cc-monitor', controlCenterMonitor);
app.all('/api/cc-services', controlCenterServices);
app.all('/api/cc-providers', controlCenterProviders);
app.all('/api/cc-routing', controlCenterRouting);
app.all('/api/cc-servers', controlCenterServers);
app.all('/api/cc-products', controlCenterProducts);
app.all('/api/cc-pricing', controlCenterPricing);
app.all('/api/cc-transactions', controlCenterTransactions);
app.all('/api/cc-complaints', controlCenterComplaints);
app.all('/api/cc-logs', controlCenterLogs);
app.all('/api/cc-settings', controlCenterSettings);
app.all('/api/cc-sync-store', controlCenterSyncStore);
app.all('/api/cc-product-import/sources', controlCenterAuth, controlCenterProductImport);
app.all('/api/cc-product-import/preview', controlCenterAuth, controlCenterProductImport);
app.all('/api/cc-product-import/commit', controlCenterAuth, controlCenterProductImport);
app.all('/api/cc-product-import/history', controlCenterAuth, controlCenterProductImport);

// DIAGNOSTIK FILE CONTROL CENTER
import fs from 'fs';
app.get('/api/cc-diagnostik', (req, res) => {
  const filePath = path.resolve('public/control-center-login.html');

  res.json({
    cwd: process.cwd(),
    filePath,
    exists: fs.existsSync(filePath),
    publicExists: fs.existsSync(path.resolve('public'))
  });
});

app.get('/api/cc-baca-file', (req, res) => {
  res.sendFile(
    path.resolve('public/control-center-login.html'),
    (err) => {
      if (err) {
        res.status(err.statusCode || 500).send(err.message);
      }
    }
  );
});

// Aset statis non-dashboard. index.html sudah ditangani oleh route yang terlindungi.
app.use(express.static('public'));

// TES EXPRESS

app.get('/api/express-test', (req, res) => {
  res.json({
    success: true,
    message: 'Express DIGITEK AUTO CONTENT ENGINE aktif.'
  });
});

export default app;
