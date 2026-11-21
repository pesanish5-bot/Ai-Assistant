// Sandboxed preload: no API is exposed to page scripts. Only button geometry
// crosses to main; approvals still use the existing HTTP permission boundary.
const { ipcRenderer } = require('electron');
window.addEventListener('DOMContentLoaded', () => {
  let ready = false;
  let last = '';
  setInterval(() => {
    if (!ready && document.querySelector('[data-island-ready]')) {
      ready = true;
      ipcRenderer.send('island:ready');
    }
    const rects = [...document.querySelectorAll('button[data-overlay-action]:not(:disabled)')]
      .filter(button => button.getAttribute('tabindex') !== '-1' && !button.closest('[data-on="false"]'))
      .map(button => {
        const { x, y, width, height } = button.getBoundingClientRect();
        return { x, y, width, height };
      });
    const next = JSON.stringify(rects);
    if (next !== last) { last = next; ipcRenderer.send('island:buttons', rects); }
  }, 50);
});
