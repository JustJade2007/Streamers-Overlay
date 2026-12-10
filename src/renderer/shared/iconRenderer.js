(function (root) {
  'use strict';

  /**
   * Renders a platform icon or role/status badge safely without passing untrusted HTML.
   */
  function createIconElement(key, settings, sizePx) {
    const defaults = root.OverlayDefaults?.DEFAULT_ICONS || {};
    const meta = defaults[key];
    if (!meta) return null;

    const iconCfg = settings?.icons?.[key] || {
      enabled: true,
      color: meta.defaultColor,
      customDataUrl: ''
    };
    if (iconCfg.enabled === false) return null;

    const size = Math.max(12, Math.min(48, Number(sizePx) || settings?.chatOverlay?.iconSize || 18));
    const wrap = document.createElement('span');
    wrap.className = `sc-icon sc-icon-${meta.category} sc-icon-${key}`;
    wrap.title = meta.label;
    wrap.style.width = `${size}px`;
    wrap.style.height = `${size}px`;
    wrap.style.color = iconCfg.color || meta.defaultColor;

    if (
      iconCfg.customDataUrl &&
      typeof iconCfg.customDataUrl === 'string' &&
      iconCfg.customDataUrl.startsWith('data:image/')
    ) {
      const img = document.createElement('img');
      img.src = iconCfg.customDataUrl;
      img.alt = meta.label;
      img.style.width = '100%';
      img.style.height = '100%';
      img.style.objectFit = 'contain';
      img.style.display = 'block';
      wrap.appendChild(img);
    } else {
      // Static trusted template from DEFAULT_ICONS
      wrap.innerHTML = meta.svg;
    }

    return wrap;
  }

  root.IconRenderer = { createIconElement };
})(typeof globalThis !== 'undefined' ? globalThis : window);
