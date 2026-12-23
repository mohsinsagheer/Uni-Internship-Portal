const root = document.getElementById('root');
const listeners = new AbortController();
const pending = [];
let loading;

function startPortal() {
  loading ??= import('./main.jsx').then(({ mount }) => {
    mount(() => {
      listeners.abort();
      root.removeAttribute('aria-busy');
      for (const action of pending.splice(0)) action();
    });
  }).catch(() => {
    loading = undefined;
    pending.length = 0;
    root.removeAttribute('aria-busy');
    const alert = document.createElement('p');
    alert.setAttribute('role', 'alert');
    alert.textContent = 'Could not load the portal. Check your connection and reload this page.';
    root.querySelector('form')?.prepend(alert);
  });
}

if (!root.hasChildNodes()) {
  startPortal();
} else {
  // The static form works while React downloads. Keep the first action, including
  // keyboard submissions and password-manager autofill, through hydration.
  const options = { signal: listeners.signal };
  for (const event of ['pointerdown', 'focusin', 'input', 'change']) {
    root.addEventListener(event, startPortal, options);
  }
  root.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button || (button.type === "submit" && button.form)) return;
    event.preventDefault();
    root.setAttribute('aria-busy', 'true');
    pending.push(() => button.click());
    startPortal();
  }, options);
  root.addEventListener('submit', event => {
    event.preventDefault();
    root.setAttribute('aria-busy', 'true');
    pending.push(() => event.target.requestSubmit());
    startPortal();
  }, options);

  // Restore sessions immediately on returning browsers and across tabs.
  window.addEventListener('storage', startPortal, options);
  const campus = localStorage.getItem('cui_portal_campus');
  if (campus) document.getElementById('campus-select').value = campus;
  if (campus || location.pathname !== '/' || localStorage.length || sessionStorage.length) {
    startPortal();
  } else if (indexedDB.databases) {
    indexedDB.databases().then(databases => {
      if (databases.length) startPortal();
    }).catch(startPortal);
  } else {
    startPortal();
  }
}
