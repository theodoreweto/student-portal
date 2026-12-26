(function () {
  'use strict';
  var ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
  var MAX_BYTES = 2 * 1024 * 1024;

  function esc(v) {
    return String(v || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
  }
  function initials(name) {
    var parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    return (parts[0].charAt(0) + (parts.length > 1 ? parts[parts.length - 1].charAt(0) : '')).toUpperCase();
  }
  function html(url, name, size) {
    var s = Number(size) || 96;
    var style = 'width:' + s + 'px;height:' + s + 'px;border-radius:50%;object-fit:cover;border:2px solid #e5ddf5;flex:0 0 auto;';
    if (url) return '<img src="' + esc(url) + '" alt="Profile photo" style="' + style + '">';
    return '<div aria-label="Profile initials" style="' + style + 'background:linear-gradient(135deg,#34215f,#6d4bb0);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:' + Math.round(s * 0.34) + 'px;">' + esc(initials(name)) + '</div>';
  }
  async function upload(client, opts) {
    var file = opts.file;
    if (!file) throw new Error('Choose a photo first.');
    if (ALLOWED_TYPES.indexOf(file.type) === -1) throw new Error('Use a JPG, PNG or WebP image.');
    if (file.size > MAX_BYTES) throw new Error('Photo must be 2 MB or smaller.');
    var path = String(opts.path || '').trim();
    if (!path) throw new Error('Invalid photo path.');
    var up = await client.storage.from('avatars').upload(path, file, { upsert: true, contentType: file.type });
    if (up.error) throw up.error;
    var pub = client.storage.from('avatars').getPublicUrl(path);
    var url = pub && pub.data && pub.data.publicUrl;
    if (!url) throw new Error('Could not get the uploaded photo URL.');
    var db = await client.from(opts.table).update({ avatar_url: url + '?v=' + Date.now() }).eq('user_id', opts.user_id);
    if (db.error) throw db.error;
    return url + '?v=' + Date.now();
  }
  async function remove(client, opts) {
    var db = await client.from(opts.table).update({ avatar_url: null }).eq('user_id', opts.user_id);
    if (db.error) throw db.error;
    if (opts.path) await client.storage.from('avatars').remove([opts.path]);
  }
  function fmtDate(value) {
    if (!value) return '—';
    var d = new Date(value);
    return isNaN(d.getTime()) ? '—' : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  }
  window.ATI_PROFILE_PHOTO = { html: html, initials: initials, upload: upload, remove: remove, fmtDate: fmtDate };
})();
