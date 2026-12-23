(function (window) {
  'use strict';

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function short(value, max) {
    var text = value == null || value === '' ? '—' : String(value);
    if (text.length > (max || 90)) return text.slice(0, max || 90) + '…';
    return text;
  }

  function prettyDate(value) {
    if (!value) return '—';
    var d = new Date(value);
    return isNaN(d.getTime()) ? String(value) : d.toLocaleString();
  }

  function fieldKind(column, value) {
    if (/^(is_|has_)/.test(column) || typeof value === 'boolean') return 'boolean';
    if (column === 'academic_results' || column === 'notifications' || (value && typeof value === 'object')) return 'json';
    if (/(_at|_date)$/.test(column)) return column.endsWith('_date') ? 'date' : 'datetime';
    if (/(_score|_max|_average|amount|amount_paid|week|total_weeks|average|aggregate|class_rank|class_size|admission_year|week_number|present|absent|weekday|period|size_bytes)$/.test(column)
      || typeof value === 'number') return 'number';
    if (/^(body|description|note|notes|decision_notes|review_comment|teacher_comment|detail)$/.test(column)) return 'textarea';
    return 'text';
  }

  function formatValue(value) {
    if (value == null) return '';
    if (typeof value === 'object') return JSON.stringify(value);
    return String(value);
  }

  function mount(options) {
    var container = options && options.container;
    var client = options && options.client;
    var onToast = options && options.onToast;
    if (!container || !client) return;

    var state = {
      catalog: [], role: '', name: '', department: '',
      entityType: '', pk: 'id', columns: [], editable: [],
      rows: [], binItems: [], tab: 'records',
    };

    container.innerHTML =
      '<div class="ati-dm">' +
        '<div class="ati-dm-bar">' +
          '<div class="ati-dm-tabs">' +
            '<button type="button" class="ati-dm-tab active" data-dm-tab="records">Manage records</button>' +
            '<button type="button" class="ati-dm-tab" data-dm-tab="bin">Recycle bin <span class="ati-dm-count" data-dm-bin-count>0</span></button>' +
          '</div>' +
          '<p class="ati-dm-hint">Visible records only · Deleted items can be recovered or permanently removed</p>' +
        '</div>' +
        '<p class="message ati-dm-message" data-dm-message role="status"></p>' +

        '<section class="ati-dm-card" data-dm-panel="records">' +
          '<h2>Edit or delete records</h2>' +
          '<p class="ati-dm-sub">Choose a record type, then edit or delete any row you can access. Deleted items go to the recycle bin.</p>' +
          '<div class="ati-dm-controls">' +
            '<label>Record type<select data-dm-entity></select></label>' +
            '<label>Search any field<input type="search" data-dm-search placeholder="Enter a name, ID, or keyword"></label>' +
            '<button type="button" class="button button-primary" data-dm-load>Load records</button>' +
          '</div>' +
          '<div class="ati-dm-table-wrap"><table><thead data-dm-head></thead><tbody data-dm-rows></tbody></table></div>' +
        '</section>' +

        '<section class="ati-dm-card" data-dm-panel="bin" hidden>' +
          '<h2>Recycle bin</h2>' +
          '<p class="ati-dm-sub">Recover a deleted item to put it back, or delete it permanently to erase it for good.</p>' +
          '<div class="ati-dm-controls">' +
            '<label>Filter by type<select data-dm-bin-filter><option value="">All record types</option></select></label>' +
            '<button type="button" class="button button-outline btn-refresh" data-dm-bin-load><svg class="btn-refresh-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg><span>Reload recycle bin</span></button>' +
          '</div>' +
          '<div class="ati-dm-table-wrap"><table><thead><tr><th>Type</th><th>Item</th><th>Deleted by</th><th>Deleted at</th><th>Action</th></tr></thead><tbody data-dm-bin-rows></tbody></table></div>' +
        '</section>' +
      '</div>';

    var $ = function (sel) { return container.querySelector(sel); };
    var msgEl = $('[data-dm-message]');

    function message(text, isError) {
      if (!msgEl) return;
      msgEl.textContent = text || '';
      msgEl.classList.toggle('error', !!isError);
    }

    function toast(text) {
      if (onToast) return onToast(text);
      var el = document.getElementById('toast');
      if (!el) return;
      el.textContent = text;
      el.classList.add('show');
      clearTimeout(el._t);
      el._t = setTimeout(function () { el.classList.remove('show'); }, 2800);
    }

    async function invoke(action, payload) {
      var result = await client.functions.invoke('recycle-bin', {
        body: Object.assign({ action: action }, payload || {}),
      });
      if (result.error) {
        var detail = result.data && result.data.error;
        if (!detail && result.error.context && typeof result.error.context.json === 'function') {
          try { var body = await result.error.context.json(); detail = body && body.error; } catch (e) {}
        }
        throw new Error(detail || result.error.message || 'Request failed.');
      }
      if (result.data && result.data.error) throw new Error(result.data.error);
      return result.data || {};
    }

    function setTab(tab) {
      state.tab = tab;
      container.querySelectorAll('[data-dm-tab]').forEach(function (b) {
        b.classList.toggle('active', b.getAttribute('data-dm-tab') === tab);
      });
      container.querySelectorAll('[data-dm-panel]').forEach(function (p) {
        p.hidden = p.getAttribute('data-dm-panel') !== tab;
      });
      message('', false);
      if (tab === 'bin') loadBin();
      else loadRecords();
    }

    function renderEntitySelects() {
      var select = $('[data-dm-entity]');
      var filter = $('[data-dm-bin-filter]');
      var options = state.catalog.map(function (e) {
        return '<option value="' + esc(e.type) + '">' + esc(e.label) + '</option>';
      }).join('');
      if (select) select.innerHTML = options;
      if (filter) filter.innerHTML = '<option value="">All record types</option>' + options;
      if (state.catalog.length) {
        var first = state.catalog[0].type;
        state.entityType = first;
        if (select) select.value = first;
      }
    }

    function displayColumns() {
      var preferred = ['full_name', 'applicant_name', 'name', 'title', 'subject_name', 'student_id', 'staff_id', 'email', 'programme_choice', 'programme', 'department', 'class_name', 'subject', 'status', 'is_active', 'score', 'amount', 'phone', 'form', 'house'];
      var chosen = state.columns.filter(function (c) { return preferred.indexOf(c) !== -1; });
      if (!chosen.length) chosen = state.columns.slice(0, 6);
      return chosen.slice(0, 7);
    }

    function renderRecords() {
      var head = $('[data-dm-head]');
      var body = $('[data-dm-rows]');
      if (!head || !body) return;
      var cols = displayColumns();
      head.innerHTML = '<tr>' + cols.map(function (c) {
        return '<th>' + esc(c.replace(/_/g, ' ')) + '</th>';
      }).join('') + '<th>Action</th></tr>';
      if (!state.rows.length) {
        body.innerHTML = '<tr><td colspan="' + (cols.length + 1) + '" class="ati-dm-muted">No matching records found.</td></tr>';
        return;
      }
      body.innerHTML = state.rows.map(function (row) {
        var id = String(row[state.pk] || '');
        var cells = cols.map(function (c) {
          return '<td>' + esc(short(typeof row[c] === 'boolean' ? (row[c] ? 'Yes' : 'No') : row[c], 70)) + '</td>';
        }).join('');
        return '<tr>' + cells +
          '<td><div class="ati-dm-actions">' +
            '<button type="button" class="ati-dm-btn" data-dm-edit="' + esc(id) + '">Edit</button>' +
            '<button type="button" class="ati-dm-btn danger" data-dm-delete="' + esc(id) + '">Delete</button>' +
          '</div></td></tr>';
      }).join('');
    }

    async function loadRecords() {
      var body = $('[data-dm-rows]');
      if (body) body.innerHTML = '<tr><td class="ati-dm-muted">Loading…</td></tr>';
      try {
        var res = await invoke('list_records', {
          entity_type: state.entityType,
          search: ($('[data-dm-search]') || {}).value || '',
        });
        state.rows = res.rows || [];
        state.columns = res.columns || [];
        state.editable = res.editable || [];
        state.pk = res.pk || 'id';
        renderRecords();
        message('', false);
      } catch (err) {
        state.rows = [];
        renderRecords();
        message(err.message || 'Could not load records.', true);
      }
    }

    function entityRow(id) {
      return state.rows.find(function (r) { return String(r[state.pk]) === String(id); });
    }

    function openEditDialog(id) {
      var row = entityRow(id);
      if (!row) return;
      var dialog = $('[data-dm-dialog]');
      if (!dialog) {
        dialog = document.createElement('dialog');
        dialog.className = 'ati-dm-dialog';
        dialog.setAttribute('data-dm-dialog', '');
        container.appendChild(dialog);
      }
      var entityLabel = (state.catalog.find(function (e) { return e.type === state.entityType; }) || {}).label || state.entityType;
      var fields = state.editable.map(function (column) {
        var value = row[column];
        var kind = fieldKind(column, value);
        var label = esc(column.replace(/_/g, ' '));
        var name = 'data-dm-field="' + esc(column) + '"';
        var input;
        if (kind === 'boolean') {
          input = '<label class="ati-dm-check"><input type="checkbox" ' + name + (value ? ' checked' : '') + '> ' + label + '</label>';
        } else if (kind === 'textarea' || kind === 'json') {
          input = '<label class="ati-dm-full">' + label + '<textarea ' + name + ' rows="3">' + esc(formatValue(value)) + '</textarea></label>';
        } else {
          var type = kind === 'number' ? 'number' : (kind === 'date' ? 'date' : 'text');
          var step = kind === 'number' ? ' step="any"' : '';
          input = '<label>' + label + '<input type="' + type + '"' + step + ' ' + name + ' value="' + esc(formatValue(value)) + '"></label>';
        }
        return input;
      }).join('');

      dialog.innerHTML =
        '<form class="ati-dm-dialog-inner" data-dm-edit-form>' +
          '<div class="ati-dm-dialog-head"><div><h2>Edit record</h2><p class="ati-dm-sub">' + esc(entityLabel) + '</p></div>' +
          '<button type="button" class="ati-dm-btn" data-dm-close>Close</button></div>' +
          '<div class="ati-dm-grid">' + fields + '</div>' +
          '<p class="ati-dm-error" data-dm-dialog-error role="alert"></p>' +
          '<div class="ati-dm-dialog-actions">' +
            '<button type="button" class="ati-dm-btn" data-dm-close>Cancel</button>' +
            '<button type="submit" class="button button-primary">Save changes</button>' +
          '</div>' +
        '</form>';
      var errEl = dialog.querySelector('[data-dm-dialog-error]');
      dialog.querySelectorAll('[data-dm-close]').forEach(function (btn) {
        btn.addEventListener('click', function () { dialog.close(); });
      });
      var form = dialog.querySelector('[data-dm-edit-form]');
      form.addEventListener('submit', async function (e) {
        e.preventDefault();
        if (errEl) errEl.textContent = '';
        var patch = {};
        form.querySelectorAll('[data-dm-field]').forEach(function (input) {
          var col = input.getAttribute('data-dm-field');
          var val = input.type === 'checkbox' ? input.checked : input.value;
          if (val === '' && input.type !== 'text') val = null;
          if (col === 'academic_results' || col === 'notifications') {
            try { val = val ? JSON.parse(val) : null; }
            catch (parseErr) {
              if (errEl) errEl.textContent = 'Invalid JSON in ' + col + '.';
              return;
            }
          }
          patch[col] = val;
        });
        try {
          await invoke('update_record', { entity_type: state.entityType, entity_id: id, patch: patch });
          dialog.close();
          message('Record updated.', false);
          toast('Record updated.');
          await loadRecords();
        } catch (err) {
          if (errEl) errEl.textContent = err.message || 'Could not save changes.';
        }
      });
      if (typeof dialog.showModal === 'function') dialog.showModal();
    }

    async function deleteRow(id) {
      var row = entityRow(id);
      var label = row ? (row.full_name || row.title || row.name || row.subject_name || row.student_id || id) : id;
      if (!window.confirm('Move "' + label + '" to the recycle bin? You can recover it later.')) return;
      try {
        await invoke('delete_record', { entity_type: state.entityType, entity_id: id });
        message('"' + label + '" moved to the recycle bin.', false);
        toast('Moved to recycle bin.');
        await loadRecords();
        await loadBinCount();
      } catch (err) {
        message(err.message || 'Could not delete record.', true);
      }
    }

    function renderBin() {
      var body = $('[data-dm-bin-rows]');
      if (!body) return;
      var items = state.binItems;
      var filter = ($('[data-dm-bin-filter]') || {}).value || '';
      if (filter) items = items.filter(function (i) { return i.entity_type === filter; });
      var countEl = $('[data-dm-bin-count]');
      if (countEl) countEl.textContent = String(state.binItems.length);
      if (!items.length) {
        body.innerHTML = '<tr><td colspan="5" class="ati-dm-muted">Recycle bin is empty.</td></tr>';
        return;
      }
      body.innerHTML = items.map(function (item) {
        var id = String(item.id);
        return '<tr>' +
          '<td><span class="ati-dm-type">' + esc(String(item.entity_type || '').replace(/_/g, ' ')) + '</span></td>' +
          '<td><strong>' + esc(short(item.display_label, 90)) + '</strong>' +
            (item.deleted_reason ? '<div class="ati-dm-muted">' + esc(short(item.deleted_reason, 90)) + '</div>' : '') + '</td>' +
          '<td>' + esc(item.deleted_by_name || item.deleted_by_role || '—') + '</td>' +
          '<td>' + esc(prettyDate(item.deleted_at)) + '</td>' +
          '<td><div class="ati-dm-actions">' +
            '<button type="button" class="ati-dm-btn restore" data-dm-recover="' + esc(id) + '">Recover</button>' +
            '<button type="button" class="ati-dm-btn danger" data-dm-purge="' + esc(id) + '">Delete permanently</button>' +
          '</div></td></tr>';
      }).join('');
    }

    async function loadBin() {
      var body = $('[data-dm-bin-rows]');
      if (body) body.innerHTML = '<tr><td class="ati-dm-muted">Loading…</td></tr>';
      try {
        var res = await invoke('list_deleted', {});
        state.binItems = res.items || [];
        renderBin();
        message('', false);
      } catch (err) {
        state.binItems = [];
        renderBin();
        message(err.message || 'Could not load recycle bin.', true);
      }
    }

    async function loadBinCount() {
      try {
        var res = await invoke('list_deleted', {});
        state.binItems = res.items || [];
        var countEl = $('[data-dm-bin-count]');
        if (countEl) countEl.textContent = String(state.binItems.length);
        if (state.tab === 'bin') renderBin();
      } catch (e) {}
    }

    function binItem(id) {
      return state.binItems.find(function (i) { return i.id === id; });
    }

    async function recoverItem(id) {
      var item = binItem(id);
      var label = item ? item.display_label : id;
      if (!window.confirm('Recover "' + label + '"? It will be restored to its original records.')) return;
      try {
        await invoke('recover', { bin_id: id });
        message('"' + label + '" recovered.', false);
        toast('Item recovered.');
        await loadBin();
        if (state.tab === 'records') await loadRecords();
      } catch (err) {
        message(err.message || 'Could not recover item.', true);
      }
    }

    async function purgeItem(id) {
      var item = binItem(id);
      var label = item ? item.display_label : id;
      if (!window.confirm('Permanently delete "' + label + '"? This cannot be undone.')) return;
      try {
        await invoke('purge', { bin_id: id });
        message('"' + label + '" permanently deleted.', false);
        toast('Permanently deleted.');
        await loadBin();
      } catch (err) {
        message(err.message || 'Could not permanently delete item.', true);
      }
    }

    container.addEventListener('click', function (e) {
      var tab = e.target.closest('[data-dm-tab]');
      if (tab) { setTab(tab.getAttribute('data-dm-tab')); return; }
      var load = e.target.closest('[data-dm-load]');
      if (load) { loadRecords(); return; }
      var loadBinBtn = e.target.closest('[data-dm-bin-load]');
      if (loadBinBtn) { loadBin(); return; }
      var edit = e.target.closest('[data-dm-edit]');
      if (edit) { openEditDialog(edit.getAttribute('data-dm-edit')); return; }
      var del = e.target.closest('[data-dm-delete]');
      if (del) { deleteRow(del.getAttribute('data-dm-delete')); return; }
      var rec = e.target.closest('[data-dm-recover]');
      if (rec) { recoverItem(rec.getAttribute('data-dm-recover')); return; }
      var purge = e.target.closest('[data-dm-purge]');
      if (purge) { purgeItem(purge.getAttribute('data-dm-purge')); return; }
    });
    container.addEventListener('change', function (e) {
      if (e.target.matches('[data-dm-entity]')) {
        state.entityType = e.target.value;
        loadRecords();
      } else if (e.target.matches('[data-dm-bin-filter]')) {
        renderBin();
      }
    });
    var searchInput = $('[data-dm-search]');
    if (searchInput) {
      var timer;
      searchInput.addEventListener('input', function () {
        clearTimeout(timer);
        timer = setTimeout(loadRecords, 300);
      });
    }

    (async function init() {
      try {
        var res = await invoke('get_catalog', {});
        state.catalog = res.entities || [];
        state.role = res.role || '';
        state.name = res.name || '';
        state.department = res.department || '';
        renderEntitySelects();
        await Promise.all([loadRecords(), loadBinCount()]);
      } catch (err) {
        message(err.message || 'Could not initialize record manager.', true);
      }
    })();

    return {
      refresh: function () {
        if (state.tab === 'bin') loadBin();
        else loadRecords();
        loadBinCount();
      },
    };
  }

  window.ATI_DATA_MANAGER = { mount: mount };
})(window);
