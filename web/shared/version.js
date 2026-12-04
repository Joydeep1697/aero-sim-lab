/* VEDA Design release. Every build pack, design JSON and report carries it, so a result can be traced to the code that made it.
   Bump it with each tagged release (git tag v<version>). */
(function (root) {
  'use strict';
  const Version = { VERSION: '0.9.0', RELEASED: '2026-12-05', NAME: 'competition beta' };
  if (typeof module !== 'undefined' && module.exports) module.exports = Version;
  root.VEDA = root.VEDA || {}; root.VEDA.Version = Version;
})(typeof window !== 'undefined' ? window : globalThis);
