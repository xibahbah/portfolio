const preferenceKey = 'keithgong.portfolio.mode';
const url = new URL(location.href);
let preference;
try { preference = localStorage.getItem(preferenceKey); } catch { /* Private browsing. */ }

function remember(value) {
  try { localStorage.setItem(preferenceKey, value); } catch { /* Links still work. */ }
}
if (url.searchParams.get('mode') === 'dark') {
  preference = 'dark';
  remember(preference);
  url.searchParams.delete('mode');
  history.replaceState(history.state, '', url);
}

const lightSwitch = document.querySelector('#light-switch');
lightSwitch.addEventListener('click', () => remember('light'));
for (const anchor of document.querySelector('.masthead').querySelectorAll('a')) {
  anchor.search = url.search;
}

if (preference === 'light' || (preference !== 'dark' && matchMedia('(prefers-reduced-motion: reduce)').matches)) {
  location.replace('photo.html' + url.search);
} else {
  import('./main.js').then(module => module.startDarkroom()).catch(error => {
    console.warn('Darkroom unavailable:', error.message);
    location.replace((error.page || 'photo.html') + url.search);
  });
}
