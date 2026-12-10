(function (root) {
  'use strict';

  /**
   * Manages unlocked overlay drag-to-move and 8-direction resize handles
   * communicating exact bounds to Electron main process.
   */
  function initOverlayChrome(target, labelText, options = {}) {
    const chrome = document.createElement('div');
    chrome.className = 'overlay-chrome';
    chrome.innerHTML = `
      <div class="overlay-drag-bar">
        <span class="overlay-drag-title"></span>
        <span class="overlay-drag-hint"></span>
        <button type="button" class="overlay-lock-btn">Lock</button>
      </div>
      <div class="resize-handle rh-n" data-dir="n"></div>
      <div class="resize-handle rh-s" data-dir="s"></div>
      <div class="resize-handle rh-e" data-dir="e"></div>
      <div class="resize-handle rh-w" data-dir="w"></div>
      <div class="resize-handle rh-ne" data-dir="ne"></div>
      <div class="resize-handle rh-nw" data-dir="nw"></div>
      <div class="resize-handle rh-se" data-dir="se"></div>
      <div class="resize-handle rh-sw" data-dir="sw"></div>
    `;
    document.body.appendChild(chrome);

    const titleEl = chrome.querySelector('.overlay-drag-title');
    const hintEl = chrome.querySelector('.overlay-drag-hint');
    const lockBtn = chrome.querySelector('.overlay-lock-btn');
    const dragBar = chrome.querySelector('.overlay-drag-bar');

    titleEl.textContent = labelText;

    lockBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      root.overlayAPI.toggleLock(target);
    });

    let activeOp = null;

    async function beginPointerOp(e, mode, dir = '') {
      if (e.button !== 0) return;
      if (e.target.closest('.overlay-lock-btn')) return;
      e.preventDefault();
      const startBounds = await root.overlayAPI.getWindowBounds(target);
      if (!startBounds) return;
      activeOp = {
        mode,
        dir,
        startScreenX: e.screenX,
        startScreenY: e.screenY,
        startBounds
      };
    }

    dragBar.addEventListener('mousedown', (e) => beginPointerOp(e, 'move'));

    chrome.querySelectorAll('.resize-handle').forEach((handle) => {
      handle.addEventListener('mousedown', (e) => {
        beginPointerOp(e, 'resize', handle.dataset.dir);
      });
    });

    window.addEventListener('mousemove', (e) => {
      if (!activeOp) return;
      const dx = e.screenX - activeOp.startScreenX;
      const dy = e.screenY - activeOp.startScreenY;
      const b = { ...activeOp.startBounds };

      if (activeOp.mode === 'move') {
        b.x += dx;
        b.y += dy;
      } else {
        const dir = activeOp.dir;
        const minW = options.minWidth || 240;
        const minH = options.minHeight || 160;

        if (dir.includes('e')) {
          b.width = Math.max(minW, b.width + dx);
        }
        if (dir.includes('s')) {
          b.height = Math.max(minH, b.height + dy);
        }
        if (dir.includes('w')) {
          const nextW = Math.max(minW, b.width - dx);
          b.x += b.width - nextW;
          b.width = nextW;
        }
        if (dir.includes('n')) {
          const nextH = Math.max(minH, b.height - dy);
          b.y += b.height - nextH;
          b.height = nextH;
        }
      }

      root.overlayAPI.setWindowBounds(target, b);
    });

    window.addEventListener('mouseup', () => {
      activeOp = null;
    });

    return {
      updateState(locked, hotkey) {
        document.body.classList.toggle('is-locked', Boolean(locked));
        document.body.classList.toggle('is-unlocked', !locked);
        const prettyHotkey = String(hotkey || 'CommandOrControl+Shift+L')
          .replace('CommandOrControl', 'Ctrl');
        hintEl.textContent = `Drag to move • ${prettyHotkey} to lock`;
      }
    };
  }

  root.OverlayChrome = { initOverlayChrome };
})(typeof globalThis !== 'undefined' ? globalThis : window);
