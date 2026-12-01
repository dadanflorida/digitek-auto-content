(function () {
  let checking = false;
  let redirected = false;

  async function checkSession() {
    if (checking || redirected) return;

    checking = true;

    try {
      const response = await fetch('/api/cc-monitor', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store'
      });

      if (response.status === 401) {
        redirected = true;
        window.location.replace('/control-center-login.html');
      }

    } catch (error) {
      // Gangguan jaringan tidak langsung mengakhiri sesi.
    } finally {
      checking = false;
    }
  }

  // Periksa ketika halaman dibuka.
  checkSession();

  // Periksa ulang setiap 30 detik.
  setInterval(checkSession, 30000);

})();
