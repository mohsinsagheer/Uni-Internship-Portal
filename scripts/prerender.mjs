import { readFile, writeFile } from 'node:fs/promises';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import postcss from 'postcss';
import tailwindcss from 'tailwindcss';
import autoprefixer from 'autoprefixer';
import config from '../tailwind.config.js';
import { createServer } from 'vite';

// Render only the public entry screen. No Firebase connection or user data at build time.
const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, ws: false, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
});
try {
  const { default: AuthModal } = await server.ssrLoadModule('/src/components/auth/AuthModal.jsx');
  const { PortalContext } = await server.ssrLoadModule('/src/context/portal.js');
  const { CAMPUSES } = await server.ssrLoadModule('/src/data/initialData.js');
  const value = { campuses: CAMPUSES, selectedCampus: 'isb', currentUser: null };
  const html = renderToString(createElement(PortalContext.Provider, { value },
    createElement('div', { className: 'min-h-screen bg-[#f1f5f9]' },
      createElement(AuthModal, { isOpen: true }))));
  const page = await readFile('dist/index.html', 'utf8');
  const root = '<div id="root"></div>';
  if (!page.includes(root)) throw new Error('Missing portal root');
  const rendered = page.replace(root, () => `<div id="root">${html}</div>`);
  // Use the same Tailwind configuration for the entry screen and full app.
  const styles = await readFile('src/index.css', 'utf8');
  const { css } = await postcss([
    tailwindcss({ ...config, content: [{ raw: rendered, extension: 'html' }] }),
    autoprefixer(),
  ]).process(styles, { from: 'src/index.css' });
  await writeFile('dist/index.html', rendered.replace('</head>', () => `<style>${css}</style></head>`));
} finally {
  await server.close();
}
