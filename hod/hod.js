(function () {
  'use strict';
  var config = window.ATI_ADMISSIONS_SUPABASE_CONFIG || window.ATI_SUPABASE_CONFIG || window.ATI_SUPABASE || {};
  var client = config.url && config.publishableKey && window.supabase ? window.supabase.createClient(config.url, config.publishableKey) : null;
  var teachers = [];
  var approvedTeachers = [];
  var students = [];
  var classes = [];
  var departmentClasses = [];

  function $(id) { return document.getElementById(id); }
  function setMsg(id, text, isError) { var el = $(id); if (!el) return; el.textContent = text || ''; el.classList.toggle('error', !!isError); }

  function initPasswordToggles(root) {
    (root || document).querySelectorAll('[data-toggle-password]').forEach(function (btn) {
      if (btn._pwBound) return; btn._pwBound = true;
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-toggle-password');
        var input = id ? document.getElementById(id) : btn.parentElement && btn.parentElement.querySelector('input');
        if (!input) return;
        var show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        btn.innerHTML = show ? '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.94 10.94 0 0 1 12 20C5 20 1 12 1 12a21.86 21.86 0 0 1 5.06-6.94"/><path d="M9.9 4.24A10.54 10.54 0 0 1 12 4c7 0 11 8 11 8a21.83 21.83 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/><path d="M14.12 14.12a3 3 0 0 1-4.24-4.24"/></svg>' : '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>';
        btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
        btn.setAttribute('aria-pressed', show ? 'true' : 'false');
      });
    });
  }
  function toast(msg) { var el = $('toast'); if (!el) return; el.textContent = msg; el.classList.add('show'); clearTimeout(el._t); el._t = setTimeout(function(){ el.classList.remove('show'); }, 2800); }
  function esc(v) { return String(v || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }

  async function invoke(action, payload) {
    var result = await client.functions.invoke('hod-admin', { body: Object.assign({ action: action }, payload || {}) });
    if (result.error) {
      var detail = result.data && result.data.error;
      if (!detail && result.error.context && typeof result.error.context.json === 'function') { try { var b = await result.error.context.json(); detail = b && b.error; } catch (e) {} }
      throw new Error(detail || result.error.message || 'Request failed.');
    }
    if (result.data && result.data.error) throw new Error(result.data.error);
    return result.data;
  }

  function openSidebar() { $('sidebar').classList.add('is-open'); $('sidebarBackdrop').hidden = false; }
  function closeSidebar() { $('sidebar').classList.remove('is-open'); $('sidebarBackdrop').hidden = true; }

  var SIDEBAR_STATE_KEY = 'atiHodSidebarGroups';
  var collapsedSidebarGroups = {};
  try { collapsedSidebarGroups = JSON.parse(localStorage.getItem(SIDEBAR_STATE_KEY) || '{}') || {}; } catch (e) { collapsedSidebarGroups = {}; }
  function saveSidebarGroups() { try { localStorage.setItem(SIDEBAR_STATE_KEY, JSON.stringify(collapsedSidebarGroups)); } catch (e) {} }
  function applySidebarGroups() {
    document.querySelectorAll('[data-sidebar-group]').forEach(function (group) {
      var key = group.getAttribute('data-sidebar-group'); var collapsed = !!collapsedSidebarGroups[key];
      group.classList.toggle('is-collapsed', collapsed);
      var toggle = group.querySelector('.sidebar-group-toggle'); if (toggle) toggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    });
  }
  function ensureSidebarGroupVisible(view) {
    var link = document.querySelector('[data-nav="' + view + '"]'); var group = link && link.closest('[data-sidebar-group]');
    if (group && collapsedSidebarGroups[group.getAttribute('data-sidebar-group')]) { collapsedSidebarGroups[group.getAttribute('data-sidebar-group')] = false; applySidebarGroups(); saveSidebarGroups(); }
  }

  function setView(view) {
    ensureSidebarGroupVisible(view);
    document.querySelectorAll('[data-view]').forEach(function (v) { v.hidden = v.getAttribute('data-view') !== view; });
    document.querySelectorAll('[data-nav]').forEach(function (b) {
      var active = b.getAttribute('data-nav') === view; b.classList.toggle('active', active);
      if (active) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    var titles = {
      overview: ['Overview', 'Your department at a glance.'],
      classes: ['Classes', 'Create and manage classes for your department.'],
      teachers: ['Teachers', 'Teachers and their class/subject assignments.'],
      results: ['Results review', 'Approve submitted scores and submit them to the administrator for final approval and publication.'],
      notifications: ['Notifications', 'Teacher request decisions and administrator result notices.'],
      students: ['Students', 'Active student records.'],
      profile: ['My profile', 'Your HOD account details.'],
      'data-manager': ['Data & recycle bin', 'Edit or delete records in your department, then recover or permanently delete items from the recycle bin.']
    };
    var t = titles[view] || titles.overview;
    $('viewTitle').textContent = t[0]; $('viewDesc').textContent = t[1];
    if (view === 'classes') loadClasses();
    if (view === 'teachers') { loadClasses(); loadApprovedTeachers(); }
    if (view === 'students') loadStudentRequests();
    if (view === 'notifications') loadHodNotifications();
    if (view === 'results') { loadBatches().catch(function(){}); }
    if (view === 'data-manager') {
      if (window.ATI_DATA_MANAGER) {
        if (!window.__atiDataManager) {
          window.__atiDataManager = window.ATI_DATA_MANAGER.mount({
            container: $('atiDataManager'), client: client, onToast: toast
          });
        } else {
          window.__atiDataManager.refresh();
        }
      }
    }
    closeSidebar();
  }

  async function loadDashboard() {
    try {
      var res = await invoke('dashboard', {});
      var d = res || {};
      $('ovTeachers').textContent = String(d.teachers_count || 0);
      $('ovClasses').textContent = String(d.assignments_count || 0);
      $('ovStudents').textContent = String(d.students_count || 0);
      var counts = d.counts || {};
      var pending = (counts.submitted || 0) + (counts.under_review || 0) + (counts.approved || 0);
      $('ovPending').textContent = String(pending);
      // show breakdown in results message area when on overview
      teachers = d.teachers || [];
      students = d.students || [];
      classes = d.classes || [];
      departmentClasses = d.department_classes || [];
      if ($('ovDeptClasses')) $('ovDeptClasses').textContent = String(departmentClasses.length || 0);
      renderTeachers();
      renderStudents();
      renderClasses();
      fillFilters();
      fillAssignmentOptions();
      var h = d.hod || {};
      $('userIdentity').textContent = h.full_name || 'HOD';
      if (h.full_name && $('profileName')) $('profileName').textContent = h.full_name;
      if (h.department && $('profileDept')) $('profileDept').textContent = h.department;
      if (h.department && $('sidebarDept')) $('sidebarDept').textContent = h.department + ' department';
      $('profileName').textContent = h.full_name || '—';
      $('profileEmail').textContent = h.email || '—';
      $('profileDept').textContent = h.department || '—';
      $('sidebarUserEmail').textContent = h.email || '';
      $('sidebarDept').textContent = h.department ? (h.department + ' department') : 'Department workspace';
      if ($('classesDeptLabel')) $('classesDeptLabel').textContent = h.department ? (h.department + ' department') : 'your department';
      if ($('newClassProgramme') && h.department) $('newClassProgramme').value = h.department;
      if ($('classProgramme') && h.department) $('classProgramme').value = h.department;
      await loadAcademicOptions();
      fillResultSubjects();
      fillResultSemesters();
      if (d.warning) setMsg('teachersMessage', d.warning, true);
      // store counts for overview
      window.__hodCounts = Object.assign({ teachers_count: teachers.length }, counts);
      renderCounts();
      renderHodProfile(Object.assign({}, hod, d.hod || {}));
    } catch (e) {
      console.error(e);
      setMsg('teachersMessage', e.message || 'Could not load HOD data.', true);
    }
  }

  function renderCounts() {
    var c = window.__hodCounts || {};
    var el = $('resultsCounts');
    if (el) el.innerHTML = '<span class="muted">Draft: '+(c.draft||0)+'</span> · <span>Submitted: '+(c.submitted||0)+'</span> · <span>Under review: '+(c.under_review||0)+'</span> · <span>Rejected: '+(c.rejected||0)+'</span> · <span>Approved: '+(c.approved||0)+'</span> · <span>Published: '+(c.published||0)+'</span>';
  }

  var currentHod = {};

  function renderHodProfile(h) {
    if (!h) return;
    currentHod = h;
    var photo = window.ATI_PROFILE_PHOTO;
    var set = function (id, value) { var el = $(id); if (el) el.textContent = value || '—'; };
    set('profileName', h.full_name);
    set('profileEmail', h.email);
    set('profileStaffId', h.staff_id);
    set('profilePhone', h.phone);
    set('profileDept', h.department);
    set('profileCreated', photo ? photo.fmtDate(h.created_at) : '—');
    set('hodProfileHeading', h.full_name || 'HOD');
    set('hodProfileSubtitle', [h.department ? (h.department + ' department') : 'Department not set', h.email].filter(Boolean).join(' · '));
    var counts = window.__hodCounts || {};
    set('profileTeachersCount', counts.teachers_count != null ? String(counts.teachers_count) : '—');
    set('profileClassesCount', departmentClasses.length ? String(departmentClasses.length) : '—');
    var ph = $('hodProfilePhoto');
    if (ph && photo) ph.innerHTML = photo.html(h.avatar_url, h.full_name, 96);
    var rm = $('hodRemovePhotoBtn'); if (rm) rm.hidden = !h.avatar_url;
  }

  async function handleHodPhotoChange(ev) {
    var file = (ev.target.files || [])[0];
    if (!file || !client || !window.ATI_PROFILE_PHOTO) return;
    setMsg('hodPhotoMessage', 'Uploading photo…', false);
    try {
      var ext = file.type === 'image/png' ? 'png' : (file.type === 'image/webp' ? 'webp' : 'jpg');
      var url = await window.ATI_PROFILE_PHOTO.upload(client, {
        file: file, path: currentHod.user_id + '/hod-profile.' + ext,
        table: 'hods', user_id: currentHod.user_id
      });
      currentHod.avatar_url = url;
      renderHodProfile(currentHod);
      setMsg('hodPhotoMessage', 'Profile photo updated.', false);
      toast('Profile photo updated.');
    } catch (e) { setMsg('hodPhotoMessage', e.message || 'Could not upload photo.', true); }
    finally { ev.target.value = ''; }
  }

  async function removeHodPhoto() {
    if (!client || !currentHod.user_id || !window.ATI_PROFILE_PHOTO) return;
    setMsg('hodPhotoMessage', 'Removing photo…', false);
    try {
      var path = currentHod.user_id + '/hod-profile.jpg';
      await window.ATI_PROFILE_PHOTO.remove(client, { path: path, table: 'hods', user_id: currentHod.user_id });
      await window.ATI_PROFILE_PHOTO.remove(client, { path: currentHod.user_id + '/hod-profile.png', table: 'hods', user_id: currentHod.user_id });
      await window.ATI_PROFILE_PHOTO.remove(client, { path: currentHod.user_id + '/hod-profile.webp', table: 'hods', user_id: currentHod.user_id });
      currentHod.avatar_url = null;
      renderHodProfile(currentHod);
      setMsg('hodPhotoMessage', 'Profile photo removed.', false);
    } catch (e) { setMsg('hodPhotoMessage', e.message || 'Could not remove photo.', true); }
  }

  async function openTeacherProfile(teacherUserId) {
    if (!teacherUserId) return;
    var modal = $('teacherProfileModal');
    var body = $('teacherProfileBody');
    if (!modal || !body) return;
    modal.hidden = false; modal.style.display = 'flex';
    body.innerHTML = 'Loading teacher profile…';
    try {
      var res = await invoke('get_teacher_profile', { teacher_user_id: teacherUserId });
      var t = res.teacher || {};
      var photo = window.ATI_PROFILE_PHOTO;
      var items = [
        ['Full name', t.full_name], ['Email', t.email], ['Phone', t.phone], ['Department / programme', t.department],
        ['Approval status', t.approval_status || t.status],
        ['Account status', t.is_active === false ? 'Inactive' : 'Active'],
        ['Member since', photo ? photo.fmtDate(t.created_at) : '—'],
        ['Approved on', photo ? photo.fmtDate(t.approved_at) : '—']
      ];
      body.innerHTML =
        '<div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap;margin-bottom:16px;">' +
          (photo ? photo.html(t.avatar_url, t.full_name, 88) : '') +
          '<div><h3 style="margin:0 0 4px;">' + esc(t.full_name || 'Teacher') + '</h3>' +
          '<div class="muted">' + esc(t.department || 'Department not set') + '</div>' +
          '<div style="margin-top:6px;"><span class="status status-approved">Read-only profile</span></div></div>' +
        '</div>' +
        '<div class="detail-grid">' + items.map(function (pair) {
          return '<div class="detail-item"><small>' + esc(pair[0]) + '</small><div>' + esc(pair[1] || '—') + '</div></div>';
        }).join('') + '</div>' +
        '<h3 style="margin:18px 0 8px;font-size:1rem;">Classes &amp; subjects in your department</h3>' +
        '<div class="table-wrap"><table><thead><tr><th>Class</th><th>Subject</th><th>Semester</th><th>Academic year</th></tr></thead><tbody>' +
        ((res.assignments || []).length
          ? res.assignments.map(function (a) {
              return '<tr><td>' + esc(a.class_name) + '</td><td>' + esc(a.subject) + '</td><td>' + esc(a.semester_name || '—') + '</td><td>' + esc(a.academic_year || '—') + '</td></tr>';
            }).join('')
          : '<tr><td colspan="4" class="muted">No active assignments in your department.</td></tr>') +
        '</tbody></table></div>' +
        (res.assignments_in_other_departments ? '<p class="muted" style="margin-top:8px;">' + esc(String(res.assignments_in_other_departments)) + ' active assignment(s) in other departments are not shown.</p>' : '');
    } catch (e) {
      body.innerHTML = '<p class="message error">' + esc(e.message || 'Could not load teacher profile.') + '</p>';
    }
  }

  function closeTeacherProfile() {
    var modal = $('teacherProfileModal');
    if (modal) { modal.hidden = true; modal.style.display = 'none'; }
  }

  function renderTeachers() {
    var tbody = $('teachersRows');
    if (!tbody) return;
    if (!teachers.length) { tbody.innerHTML = '<tr><td colspan="6" class="muted">No teacher assignments yet.</td></tr>'; return; }
    tbody.innerHTML = teachers.map(function (t) {
      return '<tr><td>' + esc(t.full_name) + '</td><td>' + esc(t.email || '') + '</td><td>' + esc(t.class_name || '') + '</td><td>' + esc(t.subject || '') + '</td><td>' + esc(t.semester_name || '—') + '</td><td><button type="button" class="button button-outline btn-sm" data-teacher-profile="' + esc(t.teacher_user_id || '') + '" style="margin-right:6px;">Profile</button><button type="button" class="button button-outline btn-sm" data-remove-assignment="' + esc(t.assignment_id || '') + '">Remove</button></td></tr>';
    }).join('');
  }

  function teacherInHodDepartment(t) {
    var hodDept = String(currentHod.department || '').trim().toLowerCase();
    var tDept = String(t.department || '').trim().toLowerCase();
    return !hodDept || !tDept || tDept === hodDept;
  }

  async function deleteTeacher(teacherUserId) {
    var row = approvedTeachers.find(function (t) { return t.user_id === teacherUserId; }) || {};
    var name = row.full_name || 'this teacher';
    if (!window.confirm('Delete teacher "' + name + '"? Their account will be deactivated, their assignments ended, and they will lose portal access. Historical records are preserved.')) return;
    var reason = window.prompt('Reason for deleting this teacher account (required):', '') || '';
    if (reason.trim().length < 5) { toast('A reason of at least 5 characters is required.'); return; }
    try {
      await invoke('delete_teacher', { teacher_user_id: teacherUserId, reason: reason.trim() });
      toast('Teacher account deleted.');
      await loadDashboard();
    } catch (e) { toast(e.message || 'Could not delete teacher account.'); }
  }

  function renderApprovedTeachers() {
    var body = $('approvedTeachersRows');
    if (!body) return;
    if (!approvedTeachers.length) { body.innerHTML = '<tr><td colspan="4" class="muted">No approved teachers yet.</td></tr>'; return; }
    body.innerHTML = approvedTeachers.map(function (t) {
      var del = teacherInHodDepartment(t)
        ? ' <button type="button" class="button button-outline btn-sm danger" data-teacher-delete="' + esc(t.user_id || '') + '">Delete</button>'
        : '';
      return '<tr><td>' + esc(t.full_name || '') + '</td><td>' + esc(t.email || '') + '</td><td>' + esc(t.department || 'Any department') + '</td><td style="white-space:nowrap;"><button type="button" class="button button-outline btn-sm" data-teacher-profile="' + esc(t.user_id || '') + '">View profile</button>' + del + '</td></tr>';
    }).join('');
  }

  async function loadApprovedTeachers() {
    try {
      var res = await invoke('list_approved_teachers', {});
      approvedTeachers = res.teachers || [];
      renderApprovedTeachers();
      fillAssignmentOptions();
    } catch (e) { console.error(e); setMsg('assignTeacherMessage', e.message || 'Could not load approved teachers.', true); }
  }

  function statusChip(status) {
    var s = String(status||'pending').toLowerCase();
    var cls = s === 'approved' ? 'status-approved' : (s === 'rejected' ? 'status-rejected' : 'status-submitted');
    var label = s === 'approved' ? 'Approved' : (s === 'rejected' ? 'Rejected' : 'Pending');
    return '<span class="status '+cls+'">'+esc(label)+'</span>';
  }

  var academicOptions = { departments: [], classes: [], semesters: [], academic_years: [], programmes: [] };

  function fillDatalist(id, values) {
    var el = $(id); if (!el) return;
    el.innerHTML = (values || []).map(function (v) { return '<option value="' + esc(v) + '"></option>'; }).join('');
  }

  function renderClasses() {
    var tbody = $('classesBody');
    if (!tbody) return;
    if (!departmentClasses.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="muted-cell">No classes created yet.</td></tr>';
      return;
    }
    tbody.innerHTML = departmentClasses.map(function (c) {
      var status = c.status || (c.is_active === false ? 'inactive' : 'active');
      var chip = status === 'active' ? '<span class="status status-approved">Active</span>' : (status === 'archived' ? '<span class="status status-submitted">Archived</span>' : '<span class="status status-rejected">Inactive</span>');
      var usage = c.usage || {};
      var usageText = (usage.students||0)+' students · '+(usage.assignments||0)+' assignments · '+(usage.results||0)+' results';
      var meta = [c.academic_year, c.level, c.stream].filter(Boolean).join(' · ') || '—';
      return '<tr><td>'+esc(c.name)+'</td><td>'+esc(meta)+'</td><td>'+esc(usageText)+'</td><td>'+chip+'</td><td><div style="display:flex;gap:6px;flex-wrap:wrap;">'
        + '<button type="button" class="button button-outline btn-sm" data-edit-class="'+esc(c.id)+'">Edit</button>'
        + (status !== 'active' ? '<button type="button" class="button button-outline btn-sm" data-class-status="active" data-class-id="'+esc(c.id)+'">Activate</button>' : '<button type="button" class="button button-outline btn-sm" data-class-status="inactive" data-class-id="'+esc(c.id)+'">Deactivate</button>')
        + (status !== 'archived' ? '<button type="button" class="button button-outline btn-sm" data-class-status="archived" data-class-id="'+esc(c.id)+'">Archive</button>' : '')
        + '</div></td></tr>';
    }).join('');
  }

  async function loadClasses() {
    try {
      var res = await invoke('list_classes', {});
      departmentClasses = res.classes || [];
      if ($('ovDeptClasses')) $('ovDeptClasses').textContent = String(departmentClasses.filter(function(c){return (c.status||'active')!=='archived';}).length || 0);
      renderClasses();
      fillFilters();
      fillAssignmentOptions();
      fillStudentClassSelects();
      fillResultSubjects();
      fillResultSemesters();
      fillDatalist('hodClassOptions', classNameOptions());
    } catch (e) {
      console.error(e);
      setMsg('classesMessage', e.message || 'Could not load classes.', true);
    }
  }

  function classNameOptions() {
    var names = {};
    (departmentClasses || []).forEach(function (c) { if (c && c.name && (c.status || 'active') === 'active') names[String(c.name).trim()] = true; });
    (classes || []).forEach(function (a) { if (a && a.class_name) names[String(a.class_name).trim()] = true; });
    return Object.keys(names).filter(Boolean).sort();
  }

  function resetClassForm() {
    var form = $('createClassForm'); if (form) form.reset();
    if ($('classId')) $('classId').value = '';
    if ($('classStatus')) $('classStatus').value = 'active';
    var dept = ($('profileDept') && $('profileDept').textContent !== '—' ? $('profileDept').textContent : '') || '';
    if ($('newClassProgramme')) $('newClassProgramme').value = dept;
    if ($('classProgramme')) $('classProgramme').value = dept;
    var btn = $('createClassButton'); if (btn) btn.textContent = 'Create class';
  }

  async function saveClass(e) {
    e.preventDefault();
    var btn = $('createClassButton');
    setMsg('classesMessage', '', false);
    var name = (($('newClassName') || {}).value || '').trim();
    var capacityRaw = (($('newClassCapacity') || {}).value || '').trim();
    var capacity = capacityRaw === '' ? null : Number(capacityRaw);
    if (/\b[ABC]\b/i.test(name) || /\s[ABC]$/i.test(name)) {
      setMsg('classesMessage', 'Do not create A/B/C divisions. Use programme class names like Science 1, Science 2, Science 3.', true);
      return;
    }
    if (capacity != null && (!Number.isInteger(capacity) || capacity < 0)) {
      setMsg('classesMessage', 'Class capacity must be a whole number.', true);
      return;
    }
    if (btn) btn.disabled = true;
    try {
      await invoke('create_class', {
        name: name,
        academic_year: (($('newClassAcademicYear') || {}).value || '').trim() || null,
        level: (($('newClassLevel') || {}).value || '').trim() || null,
        stream: (($('newClassStream') || {}).value || '').trim() || null,
        capacity: capacity,
        status: (($('newClassStatus') || {}).value || 'active').trim()
      });
      toast('Class created.'); setMsg('classesMessage', 'Class created.', false);
      resetClassForm();
      await loadClasses();
      await loadDashboard();
    } catch (err) {
      console.error(err);
      setMsg('classesMessage', err.message || 'Could not save class.', true);
    } finally { if (btn) btn.disabled = false; }
  }


  async function handleEditClass(e) {
    e.preventDefault();
    var btn = e.target.querySelector('button[type="submit"]');
    var id = (($('classId') || {}).value || '').trim();
    var name = (($('className') || {}).value || '').trim();
    if (!id) return;
    setMsg('editClassMessage', '', false);
    var capacityRaw = (($('classCapacity') || {}).value || '').trim();
    var capacity = capacityRaw === '' ? null : Number(capacityRaw);
    if (/\b[ABC]\b/i.test(name) || /\s[ABC]$/i.test(name)) { setMsg('editClassMessage', 'Do not create A/B/C divisions. Use programme class names like Science 1, Science 2, Science 3.', true); return; }
    if (capacity != null && (!Number.isInteger(capacity) || capacity < 0)) { setMsg('editClassMessage', 'Class capacity must be a whole number.', true); return; }
    if (btn) btn.disabled = true;
    try {
      await invoke('update_class', { class_id: id, name: name, academic_year: (($('classAcademicYear') || {}).value || '').trim() || null, level: (($('classLevel') || {}).value || '').trim() || null, stream: (($('classStream') || {}).value || '').trim() || null, capacity: capacity, status: (($('classStatus') || {}).value || 'active').trim() });
      toast('Class updated.');
      closeEditClassDialog();
      await loadClasses();
      await loadDashboard();
    } catch (err) { console.error(err); setMsg('editClassMessage', err.message || 'Could not save class.', true); }
    finally { if (btn) btn.disabled = false; }
  }
  function fillDepartmentSelects() {
    var depts = academicOptions.departments || [];
    var hodDept = ($('profileDept') && $('profileDept').textContent) || '';
    ['reqStudentDepartment'].forEach(function (id) {
      var sel = $(id); if (!sel) return;
      var current = sel.value || (hodDept && hodDept !== '—' ? hodDept : '');
      sel.innerHTML = '<option value="">Select course / department</option>' +
        depts.map(function (d) { return '<option value="' + esc(d.name) + '">' + esc(d.name) + (d.code ? ' (' + esc(d.code) + ')' : '') + '</option>'; }).join('');
      var match = depts.some(function (d) { return d.name === current; });
      if (match) sel.value = current;
      else if (hodDept && hodDept !== '—' && depts.some(function (d) { return d.name === hodDept; })) sel.value = hodDept;
    });
    fillAssignmentOptions();
    fillStudentClassSelects();
    fillDatalist('hodClassOptions', classNameOptions());
    fillDatalist('hodSemesterOptions', academicOptions.semesters);
    fillDatalist('hodYearOptions', academicOptions.academic_years);
  }

  function activeDepartmentClasses() {
    return (departmentClasses || []).filter(function (c) { return (c.status || (c.is_active === false ? 'inactive' : 'active')) === 'active'; });
  }

  function fillStudentClassSelects() {
    var opts = activeDepartmentClasses().map(function (c) {
      return '<option value="' + esc(c.name) + '">' + esc(c.name) + (c.level ? ' · ' + esc(c.level) : '') + (c.academic_year ? ' · ' + esc(c.academic_year) : '') + '</option>';
    }).join('');
    ['reqStudentClass', 'editStudentClass'].forEach(function (id) {
      var sel = $(id); if (!sel) return;
      var prev = sel.value;
      sel.innerHTML = '<option value="">Select class</option>' + opts;
      if (prev && activeDepartmentClasses().some(function (c) { return c.name === prev; })) sel.value = prev;
    });
  }

  function fillAssignmentOptions() {
    var hodDept = ($('profileDept') && $('profileDept').textContent) || '';
    var teacherSel = $('assignTeacherSelect');
    if (teacherSel) {
      var prevTeacher = teacherSel.value;
      teacherSel.innerHTML = '<option value="">Select approved teacher</option>' +
        approvedTeachers.map(function (t) { return '<option value="' + esc(t.user_id) + '">' + esc(t.full_name || '') + ' (' + esc(t.email || '') + ')</option>'; }).join('');
      if (prevTeacher && approvedTeachers.some(function (t) { return t.user_id === prevTeacher; })) teacherSel.value = prevTeacher;
    }
    var classSel = $('assignTeacherClass');
    if (classSel) {
      var prevClass = classSel.value;
      var activeClasses = (departmentClasses || []).filter(function (c) { return (c.status || (c.is_active === false ? 'inactive' : 'active')) === 'active'; });
      classSel.innerHTML = '<option value="">Select class</option>' +
        activeClasses.map(function (c) { return '<option value="' + esc(c.name) + '">' + esc(c.name) + (c.level ? ' · ' + esc(c.level) : '') + (c.academic_year ? ' · ' + esc(c.academic_year) : '') + '</option>'; }).join('');
      if (prevClass && activeClasses.some(function (c) { return c.name === prevClass; })) classSel.value = prevClass;
    }
    var subjSel = $('assignTeacherSubject');
    if (subjSel) {
      var prevSubj = subjSel.value;
      var dept = (academicOptions.departments || []).find(function (d) { return d.name === hodDept; });
      var subjects = dept ? (dept.subjects || []).filter(function (s) { return s.is_active !== false; }) : [];
      subjSel.innerHTML = '<option value="">Select subject</option>' +
        subjects.map(function (s) { return '<option value="' + esc(s.name) + '">' + esc(s.name) + (s.code ? ' (' + esc(s.code) + ')' : '') + '</option>'; }).join('');
      if (prevSubj && subjects.some(function (s) { return s.name === prevSubj; })) subjSel.value = prevSubj;
    }
  }

  async function loadAcademicOptions() {
    try {
      var res = await invoke('get_academic_options', {});
      academicOptions = {
        departments: res.departments || [],
        classes: res.classes || [],
        semesters: res.semesters || [],
        academic_years: res.academic_years || [],
        programmes: res.programmes || []
      };
      fillDepartmentSelects();
    } catch (e) { console.error(e); }
  }

  async function submitTeacherAssignment(e) {
    e.preventDefault();
    var btn = $('assignTeacherBtn');
    setMsg('assignTeacherMessage', '', false);
    if (btn) btn.disabled = true;
    try {
      await invoke('assign_teacher_subject', {
        teacher_user_id: ($('assignTeacherSelect') || {}).value || '',
        class_name: ($('assignTeacherClass') || {}).value || '',
        subject: ($('assignTeacherSubject') || {}).value || '',
        semester_name: (($('assignTeacherSemester') || {}).value || '').trim(),
        academic_year: (($('assignTeacherYear') || {}).value || '').trim()
      });
      setMsg('assignTeacherMessage', 'Teacher assigned to class/subject.', false);
      toast('Teacher assigned to class/subject.');
      await loadDashboard();
      await loadApprovedTeachers();
    } catch (err) {
      console.error(err);
      setMsg('assignTeacherMessage', err.message || 'Could not assign teacher.', true);
    } finally { if (btn) btn.disabled = false; }
  }

  async function removeTeacherAssignment(assignmentId) {
    if (!window.confirm('Remove this teacher assignment? The teacher will no longer have access to this class/subject.')) return;
    try {
      await invoke('remove_teacher_assignment', { assignment_id: assignmentId });
      toast('Teacher assignment removed.');
      await loadDashboard();
    } catch (err) { toast(err.message || 'Could not remove assignment.'); }
  }

  async function loadStudentRequests() {
    var body = $('studentRequestsRows');
    if (!body) return;
    try {
      var res = await invoke('list_student_requests', {});
      var rows = res.requests || [];
      window.__hodStudentRequests = rows;
      if (!rows.length) { body.innerHTML = '<tr><td colspan="6" class="muted">No student requests yet.</td></tr>'; return; }
      body.innerHTML = rows.map(function(r){
        var when = r.created_at ? new Date(r.created_at).toLocaleString() : '—';
        var course = [r.department || r.programme, r.class_name].filter(Boolean).join(' · ');
        var action = r.status === 'rejected' ? '<button type="button" class="button button-outline btn-sm" data-resubmit-student="'+esc(r.id)+'">Correct &amp; resubmit</button>' : '';
        return '<tr><td>'+esc(r.full_name)+'</td><td>'+esc(course || '—')+'</td><td>'+statusChip(r.status)+'</td><td>'+esc(r.approved_student_id || '—')+'</td><td>'+esc(r.admin_note||'—')+'</td><td>'+esc(when)+(action?'<div style="margin-top:6px;">'+action+'</div>':'')+'</td></tr>';
      }).join('');
    } catch(e) {
      console.error(e);
      body.innerHTML = '<tr><td colspan="6" class="muted">Could not load student requests.</td></tr>';
      setMsg('studentRequestMessage', e.message || 'Could not load student requests.', true);
    }
  }

  function studentFormPayload() {
    var dept = (($('reqStudentDepartment') || {}).value || '').trim();
    return {
      full_name: (($('reqStudentName') || {}).value || '').trim(),
      date_of_birth: (($('reqStudentDob') || {}).value || '').trim(),
      gender: (($('reqStudentGender') || {}).value || '').trim(),
      department: dept,
      programme: dept,
      class_name: (($('reqStudentClass') || {}).value || '').trim(),
      house: (($('reqStudentHouse') || {}).value || '').trim(),
      phone: (($('reqStudentPhone') || {}).value || '').trim(),
      contact_email: (($('reqStudentEmail') || {}).value || '').trim(),
      hometown: (($('reqStudentHometown') || {}).value || '').trim(),
      guardian_name: (($('reqStudentGuardianName') || {}).value || '').trim(),
      guardian_phone: (($('reqStudentGuardianPhone') || {}).value || '').trim(),
      guardian_email: (($('reqStudentGuardianEmail') || {}).value || '').trim(),
      notes: (($('reqStudentNotes') || {}).value || '').trim()
    };
  }

  function resetStudentForm() {
    var form = $('studentRequestForm'); if (form) form.reset();
    fillDepartmentSelects();
  }

  async function submitStudentRequest(e) {
    if (e) e.preventDefault();
    var btn = $('submitStudentRequestBtn');
    setMsg('studentRequestMessage', '', false);
    if (btn) btn.disabled = true;
    try {
      await invoke('submit_student_request', studentFormPayload());
      resetStudentForm();
      setMsg('studentRequestMessage', 'Student request submitted for admin approval.', false);
      toast('Student request submitted for admin approval.');
      await loadStudentRequests();
    } catch (err) {
      console.error(err);
      setMsg('studentRequestMessage', err.message || 'Could not submit student request.', true);
    } finally { if (btn) btn.disabled = false; }
  }

  async function createStudent(e) {
    e.preventDefault();
    var btn = $('createStudentBtn');
    setMsg('studentRequestMessage', '', false);
    if (btn) btn.disabled = true;
    try {
      var res = await invoke('create_student', studentFormPayload());
      resetStudentForm();
      setMsg('studentRequestMessage', '', false);
      toast('Student created with ID ' + res.student_id + '.');
      showStudentCredentialDialog(res, studentFormPayload());
      await loadDashboard();
      await loadStudentRequests();
    } catch (err) {
      console.error(err);
      setMsg('studentRequestMessage', err.message || 'Could not create student.', true);
    } finally { if (btn) btn.disabled = false; }
  }

  function renderStudents() {
    var tbody = $('studentsRows');
    var q = (($('studentSearch')||{}).value || '').trim().toLowerCase();
    var cf = (($('studentClassFilter')||{}).value || 'all');
    var list = students.filter(function (s) {
      var cm = cf === 'all' || s.class_name === cf;
      var qm = !q || (String(s.full_name||'') + ' ' + String(s.student_id||'')).toLowerCase().indexOf(q) !== -1;
      return cm && qm;
    });
    if (!list.length) { tbody.innerHTML = '<tr><td colspan="6" class="muted">No students to show.</td></tr>'; return; }
    tbody.innerHTML = list.map(function (s) {
      return '<tr><td>' + esc(s.full_name) + '</td><td>' + esc(s.student_id) + '</td><td>' + esc(s.class_name || s.form || '') + '</td><td>' + esc(s.programme || '') + '</td><td>' + esc(s.house || '') + '</td><td><button class="button button-outline btn-sm" data-view-student="' + esc(s.user_id) + '">View profile</button> <button class="button button-outline btn-sm" data-edit-student="' + esc(s.user_id) + '">Edit</button></td></tr>';
    }).join('');
  }

  async function viewStudentProfile(userId) {
    if (!userId) return;
    setMsg('resultsMessage','Loading student profile…', false);
    try {
      var res = await invoke('get_student_profile', { user_id: userId });
      var p = res.profile || {};
      var box = $('studentProfileBody');
      if (box) {
        var img = p.avatar_url ? '<img src="'+esc(p.avatar_url)+'" alt="Photo" style="width:72px;height:72px;border-radius:50%;object-fit:cover;border:1px solid #d1d5db;">' : '<div class="muted">No photo</div>';
        box.innerHTML = '<div style="display:flex;gap:14px;align-items:flex-start;flex-wrap:wrap;">'+img+'<div style="display:grid;grid-template-columns:160px 1fr;gap:6px 12px;min-width:260px;">'
          + row('Full name', p.full_name) + row('Student ID', p.student_id) + row('Class', p.form || p.class_name) + row('Programme', p.programme)
          + row('Department', p.department) + row('House', p.house) + row('Gender', p.gender) + row('Admission date', p.admission_date)
          + row('Year of completion', p.year_of_completion) + row('Level', p.current_level) + row('Guardian email', p.guardian_email) + row('Guardian phone', p.guardian_phone)
          + '</div></div><p class="muted" style="margin-top:10px;">Read-only view. Profile changes are managed by admissions/admin.</p>';
      }
      openStudentModal();
      setMsg('resultsMessage','', false);
    } catch (e) { console.error(e); setMsg('resultsMessage', e.message || 'Could not load student profile.', true); }
  }
  function row(label, value){ return '<div class="muted">'+esc(label)+'</div><div>'+esc(value == null || value === '' ? '—' : String(value))+'</div>'; }

  function fillFilters() {
    var cls = $('resClass'); var cf = $('studentClassFilter');
    var classNames = classNameOptions();
    var clsOpts = '<option value="">Select class</option>' + classNames.map(function(c){ return '<option value="'+esc(c)+'">'+esc(c)+'</option>'; }).join('');
    if (cls) cls.innerHTML = clsOpts;
    if (cf) cf.innerHTML = '<option value="all">All classes</option>' + classNames.map(function(c){ return '<option value="'+esc(c)+'">'+esc(c)+'</option>'; }).join('');
  }

  function departmentSubjectNames() {
    var hodDept = ($('profileDept') && $('profileDept').textContent) || '';
    var names = [];
    var dept = (academicOptions.departments || []).find(function (d) { return d.name === hodDept; });
    (dept && dept.subjects || []).forEach(function (s) { if (s.name) names.push(String(s.name)); });
    (classes || []).forEach(function (c) { if (c.subject) names.push(String(c.subject)); });
    return [...new Set(names)].sort();
  }

  function fillResultSubjects() {
    var sub = $('resSubject'); if (!sub) return;
    var prev = sub.value;
    var names = departmentSubjectNames();
    sub.innerHTML = '<option value="">Select subject</option>' +
      names.map(function (n) { return '<option value="' + esc(n) + '">' + esc(n) + '</option>'; }).join('');
    if (prev && names.indexOf(prev) !== -1) sub.value = prev;
  }

  function fillResultSemesters() {
    var semester = $('resSemester'); if (!semester) return;
    var prev = semester.value;
    var names = [...new Set((academicOptions.semesters || []).concat(
      (classes || []).map(function (c) { return c.semester_name || ''; }),
      ['Semester 1', 'Semester 2']
    ).filter(Boolean))].sort();
    semester.innerHTML = '<option value="">Select semester</option>' +
      names.map(function (n) { return '<option value="' + esc(n) + '">' + esc(n) + '</option>'; }).join('');
    if (prev && names.indexOf(prev) !== -1) semester.value = prev;
    fillDatalist('hodSemesterOptions', names);
  }

  var currentResultRows = [];
  function statusBadge(status, isPublished) {
    var s = status || (isPublished ? 'published' : 'draft');
    var map = { draft:['#6b7280','Draft'], submitted:['#1d4ed8','Submitted'], under_review:['#7c3aed','Under review'], rejected:['#b91c1c','Rejected'], approved:['#047857','Approved'], published:['#137333','Published'] };
    var m = map[s] || ['#6b7280', s];
    return '<span style="color:'+m[0]+';font-weight:700;">'+m[1]+'</span>';
  }

  async function loadResults() {
    var cls=$('resClass').value, sub=$('resSubject').value, semester=$('resSemester').value;
    if (!cls||!sub||!semester) { setMsg('resultsMessage','Select class, subject, and semester.', true); return; }
    setMsg('resultsMessage','Loading results…', false);
    ['submitResultsBtn','approveResultsBtn','rejectResultsBtn','reviewResultsBtn'].forEach(function(id){ var b=$(id); if(b) b.disabled=true; });
    try {
      var res = await invoke('list_results', { class_name: cls, subject: sub, semester_name: semester });
      var rows = res.rows || [];
      currentResultRows = rows;
      if (!rows.length) { $('resultsRows').innerHTML = '<tr><td colspan="7" class="muted">No students/results found for this selection.</td></tr>'; setMsg('resultsMessage','No rows found.', false); return; }
      $('resultsRows').innerHTML = rows.map(function(r){
        var examStatus = r.examination_status || 'Present';
        var present = examStatus === 'Present';
        var total = (!present || r.score == null) ? (present ? '—' : examStatus) : esc(String(r.score));
        var grade = (!present || r.grade_code == null || r.grade_code === '') ? (present ? '—' : examStatus) : esc(String(r.grade_code));
        var comment = r.review_comment ? '<div class="muted" style="font-size:12px;white-space:normal;max-width:220px;">'+esc(r.review_comment)+'</div>' : '';
        return '<tr><td>'+esc(r.full_name)+'</td><td>'+esc(r.student_id)+'</td><td>'+esc(r.assessment_score==null?'':String(r.assessment_score))+'</td><td>'+esc(present ? (r.examination_score==null?'':String(r.examination_score)) : '')+'</td><td>'+esc(examStatus)+'</td><td>'+total+'</td><td>'+grade+'</td><td>'+statusBadge(r.status, r.is_published)+comment+'</td><td><button class="button button-outline btn-sm" data-view-student="'+esc(r.user_id)+'">View profile</button></td></tr>';
      }).join('');
      var by = {}; rows.forEach(function(r){ var s=r.status || (r.is_published?'published':'draft'); by[s]=(by[s]||0)+1; });
      var hasSubmitted = (by.submitted||0) > 0;
      var hasReviewable = (by.submitted||0) + (by.rejected||0) > 0;
      var hasApproved = (by.approved||0) > 0;
      var hasRejectable = (by.submitted||0) > 0;
      if ($('reviewResultsBtn')) $('reviewResultsBtn').disabled = !hasSubmitted;
      if ($('approveResultsBtn')) $('approveResultsBtn').disabled = !hasReviewable;
      if ($('rejectResultsBtn')) $('rejectResultsBtn').disabled = !hasRejectable;
      if ($('submitResultsBtn')) $('submitResultsBtn').disabled = !hasApproved;
      ['submitResultsBtn','approveResultsBtn','rejectResultsBtn','reviewResultsBtn'].forEach(function(id){ var b=$(id); if(b){ b.dataset.cls=cls; b.dataset.sub=sub; b.dataset.semester=semester; } });
      setMsg('resultsMessage', rows.length + ' row(s). Draft '+(by.draft||0)+', Submitted '+(by.submitted||0)+', Under review '+(by.under_review||0)+', Rejected '+(by.rejected||0)+', Approved '+(by.approved||0)+', Published '+(by.published||0)+'.', false);
    } catch (e) { console.error(e); setMsg('resultsMessage', e.message || 'Could not load results.', true); }
  }

  async function doResultAction(action, opts) {
    opts = opts || {};
    var btn = $(opts.btnId || 'submitResultsBtn');
    var cls = btn && btn.dataset.cls, sub = btn && btn.dataset.sub, semester = btn && btn.dataset.semester;
    if (!cls||!sub||!semester) return;
    var comment = ($('reviewComment') && $('reviewComment').value || '').trim();
    if (opts.requireComment && !comment) { setMsg('resultsMessage','A reason/comment is required when rejecting results.', true); return; }
    if (opts.confirm && !window.confirm(opts.confirm)) return;
    if (btn) btn.disabled = true;
    setMsg('resultsMessage', opts.pending || 'Working…', false);
    try {
      var res = await invoke(action, { class_name: cls, subject: sub, semester_name: semester, comment: comment || undefined });
      toast((opts.success || 'Done') + ' (' + (res.updated || 0) + ').');
      setMsg('resultsMessage', (opts.success || 'Done') + ' for ' + (res.updated || 0) + ' row(s).', false);
      if ($('reviewComment')) $('reviewComment').value = '';
      await loadResults();
      loadDashboard();
    } catch (e) { console.error(e); setMsg('resultsMessage', e.message || 'Action failed.', true); if (btn) btn.disabled = false; }
  }

  async function submitResultsToAdmin() {
    var btn = $('submitResultsBtn');
    var cls = btn && btn.dataset.cls, sub = btn && btn.dataset.sub, semester = btn && btn.dataset.semester;
    if (!cls || !sub || !semester) return;
    if (!window.confirm('Submit all approved results for ' + cls + ' / ' + sub + ' / ' + semester + ' to the administrator for final approval? Publication is authorized only by the administrator.')) return;
    if (btn) btn.disabled = true;
    setMsg('resultsMessage', 'Submitting approved results to administrator…', false);
    try {
      var res = await invoke('submit_results_to_admin', { class_name: cls, subject: sub, semester_name: semester });
      toast('Submitted ' + (res.submitted || 0) + ' results to administrator.');
      setMsg('resultsMessage', (res.submitted || 0) + ' result(s) submitted to the administrator for approval.', false);
      await loadResults();
      loadDashboard();
    } catch (err) { console.error(err); setMsg('resultsMessage', err.message || 'Could not submit results.', true); if (btn) btn.disabled = false; }
  }

  async function loadBatches() {
    var body = $('batchRows'); if (!body) return;
    setMsg('batchMessage','Loading batches…',false);
    try {
      var res = await invoke('list_result_batches', {});
      var rows = res.batches || [];
      if (!rows.length) { body.innerHTML = '<tr><td colspan="7" class="muted">No Excel upload batches found.</td></tr>'; setMsg('batchMessage','',false); return; }
      body.innerHTML = rows.map(function(b){
        var when = b.submitted_to_hod_at || b.created_at || b.updated_at;
        var sum = b.summary_json || {};
        var summary = 'Rows '+(b.valid_row_count||0)+'/'+(b.row_count||0)+(b.error_count?(', errors '+b.error_count):'') + (sum.present_count!=null ? (' · P:'+(sum.present_count||0)+' A:'+(sum.absent_count||0)+' E:'+(sum.excused_count||0)+' N:'+(sum.pending_count||0)) : '');
        var comment = b.admin_comment || b.hod_comment || '—';
        var canReview = ['Submitted to HOD','Returned by Administrator','Draft'].indexOf(String(b.status||'')) !== -1;
        var actions = canReview
          ? '<button class="button button-outline btn-sm" data-batch-approve="'+esc(b.id)+'">Approve</button> <button class="button button-outline btn-sm" data-batch-return="'+esc(b.id)+'">Return</button>'
          : '<span class="muted">No action</span>';
        return '<tr><td>'+esc(when?new Date(when).toLocaleString():'—')+'</td><td>'+esc((b.class_name||'')+' / '+(b.subject||'')+' / '+(b.semester_name||''))+'<div class="muted" style="font-size:12px;">'+esc(b.department||'')+'</div></td><td>'+esc(b.file_name||'—')+'</td><td>'+statusBadge(String(b.status||'').toLowerCase().replace(/ /g,'_'), false)+'<div class="muted" style="font-size:12px;">'+esc(b.status||'')+'</div></td><td>'+esc(summary)+'</td><td>'+esc(comment)+'</td><td style="white-space:nowrap;">'+actions+'</td></tr>';
      }).join('');
      setMsg('batchMessage', rows.length + ' batch(es).', false);
    } catch (e) {
      console.error(e); body.innerHTML = '<tr><td colspan="7" class="muted">Could not load batches.</td></tr>'; setMsg('batchMessage', e.message || 'Could not load batches.', true);
    }
  }

  async function reviewBatch(batchId, decision) {
    var comment = '';
    if (decision === 'return') {
      comment = window.prompt('Reason for returning this batch to the teacher (required):', '') || '';
      comment = comment.trim();
      if (!comment) { setMsg('batchMessage','A reason is required when returning a batch.', true); return; }
    } else {
      if (!window.confirm('Approve this batch and forward it for administrator approval?')) return;
      comment = ($('reviewComment') && $('reviewComment').value || '').trim();
    }
    setMsg('batchMessage', decision === 'approve' ? 'Approving batch…' : 'Returning batch…', false);
    try {
      await invoke('review_result_batch', { batch_id: batchId, decision: decision, comment: comment || undefined });
      toast(decision === 'approve' ? 'Batch approved.' : 'Batch returned.');
      await loadBatches();
      await loadDashboard();
      if ($('resClass')?.value && $('resSubject')?.value && $('resSemester')?.value) loadResults();
    } catch (e) { console.error(e); setMsg('batchMessage', e.message || 'Could not review batch.', true); }
  }

  async function loadHodNotifications() {
    var list = $('hodNotificationsList');
    if (!list) return;
    try {
      var res = await invoke('list_notifications', {});
      var items = res.notifications || [];
      var unread = items.filter(function(n){ return !n.is_read; }).length;
      var badge = $('navNotifBadge');
      if (badge) { badge.textContent = String(unread); badge.style.display = unread ? 'inline-flex' : 'none'; }
      if (!items.length) { list.innerHTML = '<p class="muted">No notifications yet.</p>'; return; }
      list.innerHTML = items.map(function(n){
        var go = (n.link_view === 'results' || n.link_view === 'scores') ? 'results' : (n.link_view === 'student-requests' ? 'students' : (n.link_view === 'teacher-approvals' ? 'teachers' : ''));
        return '<div class="card" style="margin-bottom:10px;' + (n.is_read ? '' : 'border-left:4px solid #2563eb;') + '">' +
          '<div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;">' +
            '<strong>'+esc(n.title)+'</strong><span class="muted" style="font-size:12px;">'+esc(n.created_at ? new Date(n.created_at).toLocaleString() : '')+'</span>' +
          '</div><p style="margin:6px 0 8px;">'+esc(n.body)+'</p>' +
          '<div style="display:flex;gap:8px;flex-wrap:wrap;">' + (go ? '<button type="button" class="button button-outline btn-sm" data-go="'+esc(go)+'">Open</button>' : '') + (n.is_read ? '' : '<button type="button" class="button button-outline btn-sm" data-hod-read-notification="'+esc(n.id)+'">Mark read</button>') + '</div>' +
        '</div>';
      }).join('');
    } catch (err) { list.innerHTML = '<p class="message error">Could not load notifications.</p>'; }
  }

  function showDashboard(hod) {
    $('loginPanel').hidden = true; $('dashboardPanel').hidden = false;
    $('userIdentity').textContent = hod.full_name || 'HOD';
    $('userIdentity').hidden = false; $('logoutButton').hidden = false; $('sidebarToggle').hidden = false;
    $('profileName').textContent = hod.full_name || '—';
    $('profileDept').textContent = hod.department || '—';
    $('sidebarDept').textContent = hod.department ? (hod.department + ' department') : 'Department workspace';
    if ($('classesDeptLabel')) $('classesDeptLabel').textContent = hod.department ? (hod.department + ' department') : 'your department';
    $('profileEmail').textContent = hod.email || '';
    $('sidebarUserEmail').textContent = hod.email || '';
    renderHodProfile(hod);
    loadDashboard();
  }
  function showLogin() {
    $('loginPanel').hidden = false; $('dashboardPanel').hidden = true;
    $('userIdentity').hidden = true; $('logoutButton').hidden = true; $('sidebarToggle').hidden = true;
    closeSidebar();
  }

  async function restoreSession() {
    if (!client) { setMsg('loginError','Portal is not configured.', true); return; }
    var { data } = await client.auth.getSession();
    var session = data && data.session;
    if (!session) { showLogin(); return; }
    try { var res = await invoke('me', {}); if (res && res.hod) showDashboard(res.hod); else showLogin(); }
    catch (e) { console.error(e); showLogin(); }
  }

  async function login(ev) {
    ev.preventDefault();
    var btn = $('loginButton'); btn.disabled = true; setMsg('loginError','',false);
    try {
      var email = $('loginEmail').value.trim(); var password = $('loginPassword').value;
      var { error } = await client.auth.signInWithPassword({ email: email, password: password });
      if (error) throw error;
      var res = await invoke('me', {});
      if (!res || !res.hod) { await client.auth.signOut(); throw new Error('This account is not an HOD account.'); }
      showDashboard(res.hod);
      $('loginForm').reset();
    } catch (e) { console.error(e); setMsg('loginError', e.message || 'Could not sign in.', true); }
    finally { btn.disabled = false; }
  }

  async function logout() { try { await client.auth.signOut(); } catch(e){} showLogin(); }

  function openStudentModal() { var m=$('studentProfileModal'); if(!m) return; m.hidden=false; m.style.display='flex'; }
  function closeStudentModal() { var m=$('studentProfileModal'); if(!m) return; m.hidden=true; m.style.display='none'; }


  function openEditClassDialog(c) {
    var dlg = $('editClassDialog'); if (!dlg || typeof dlg.showModal !== 'function') return;
    setMsg('editClassMessage', '', false);
    if ($('classId')) $('classId').value = c.id || '';
    if ($('className')) $('className').value = c.name || '';
    if ($('classAcademicYear')) $('classAcademicYear').value = c.academic_year || '';
    if ($('classLevel')) $('classLevel').value = c.level || c.class_level || '';
    if ($('classCapacity')) $('classCapacity').value = c.capacity == null ? '' : String(c.capacity);
    if ($('classStream')) $('classStream').value = c.stream || '';
    if ($('classStatus')) $('classStatus').value = c.status || (c.is_active === false ? 'inactive' : 'active');
    if ($('classProgramme')) $('classProgramme').value = ($('profileDept') && $('profileDept').textContent !== '—' ? $('profileDept').textContent : '') || '';
    if ($('editClassMeta')) $('editClassMeta').textContent = 'Update details for ' + (c.name || 'this class') + '.';
    dlg.showModal();
  }
  function closeEditClassDialog() {
    var dlg = $('editClassDialog');
    if (dlg && dlg.open) dlg.close();
    setMsg('editClassMessage', '', false);
  }

  function openEditStudentDialog(userId) {
    var row = (students || []).find(function (s) { return s.user_id === userId; });
    if (!row) { toast('Student not found in your department.'); return; }
    var dlg = $('editStudentDialog'); if (!dlg || typeof dlg.showModal !== 'function') return;
    setMsg('editStudentMessage', '', false);
    if ($('editStudentUserId')) $('editStudentUserId').value = row.user_id || '';
    if ($('editStudentName')) $('editStudentName').value = row.full_name || '';
    if ($('editStudentDob')) $('editStudentDob').value = row.date_of_birth || '';
    if ($('editStudentGender')) $('editStudentGender').value = row.gender || '';
    if ($('editStudentHouse')) $('editStudentHouse').value = row.house || '';
    if ($('editStudentPhone')) $('editStudentPhone').value = row.student_phone || '';
    if ($('editStudentEmail')) $('editStudentEmail').value = row.contact_email || '';
    if ($('editStudentHometown')) $('editStudentHometown').value = row.hometown || '';
    if ($('editStudentGuardianName')) $('editStudentGuardianName').value = row.guardian_name || '';
    if ($('editStudentGuardianPhone')) $('editStudentGuardianPhone').value = row.guardian_phone || '';
    if ($('editStudentGuardianEmail')) $('editStudentGuardianEmail').value = row.guardian_email || '';
    fillStudentClassSelects();
    if ($('editStudentClass')) $('editStudentClass').value = row.class_name || row.form || '';
    if ($('editStudentMeta')) $('editStudentMeta').textContent = 'Editing ' + (row.full_name || 'student') + (row.student_id ? ' (' + row.student_id + ')' : '') + '.';
    dlg.showModal();
  }
  function closeEditStudentDialog() {
    var dlg = $('editStudentDialog');
    if (dlg && dlg.open) dlg.close();
    setMsg('editStudentMessage', '', false);
  }

  async function saveStudentEdit(e) {
    e.preventDefault();
    var btn = e.target.querySelector('button[type="submit"]');
    setMsg('editStudentMessage', '', false);
    if (btn) btn.disabled = true;
    try {
      var res = await invoke('update_student', {
        student_user_id: (($('editStudentUserId') || {}).value || '').trim(),
        full_name: (($('editStudentName') || {}).value || '').trim(),
        class_name: (($('editStudentClass') || {}).value || '').trim(),
        date_of_birth: (($('editStudentDob') || {}).value || '').trim(),
        gender: (($('editStudentGender') || {}).value || '').trim(),
        house: (($('editStudentHouse') || {}).value || '').trim(),
        phone: (($('editStudentPhone') || {}).value || '').trim(),
        contact_email: (($('editStudentEmail') || {}).value || '').trim(),
        hometown: (($('editStudentHometown') || {}).value || '').trim(),
        guardian_name: (($('editStudentGuardianName') || {}).value || '').trim(),
        guardian_phone: (($('editStudentGuardianPhone') || {}).value || '').trim(),
        guardian_email: (($('editStudentGuardianEmail') || {}).value || '').trim()
      });
      closeEditStudentDialog();
      toast('Student updated.');
      if (res.parent_access && res.parent_access.issued) {
        showStudentCredentialDialog({ parent_access: res.parent_access }, null, true);
      }
      await loadDashboard();
    } catch (err) {
      console.error(err);
      setMsg('editStudentMessage', err.message || 'Could not update student.', true);
    } finally { if (btn) btn.disabled = false; }
  }

  var pendingCredentialNotice = '';
  function studentNoticeText(info) {
    var lines = ['Anlo Technical Institute — Portal access', ''];
    var studentName = info.full_name || info.studentName || 'Student';
    if (studentName) lines.push('Student: ' + studentName + (info.student_id ? ' (' + info.student_id + ')' : ''));
    if (info.login_email) lines.push('Student login email: ' + info.login_email);
    if (info.temporary_password) lines.push('Student password: ' + info.temporary_password);
    lines.push('Student portal: https://theodoreweto.github.io/student-portal/');
    if (info.parent_access && info.parent_access.issued) {
      lines.push('', 'Parent portal: ' + (info.parent_access.login_url || 'https://theodoreweto.github.io/student-portal/parent/'));
      lines.push('Parent login email: ' + info.parent_access.email);
      lines.push('Parent password: ' + info.parent_access.password);
    }
    lines.push('', 'Please share these credentials privately and change the password after first sign-in.');
    return lines.join('\n');
  }

  function showStudentCredentialDialog(res, original, parentOnly) {
    var dlg = $('studentCredentialDialog');
    if (!dlg || typeof dlg.showModal !== 'function') return;
    var body = $('studentCredentialBody');
    if (!body) return;
    var info = Object.assign({}, original || {}, res || {});
    pendingCredentialNotice = studentNoticeText(info);
    var rows = [];
    if (!parentOnly && info.student_id) rows.push('<label>Student ID<input value="' + esc(info.student_id) + '" readonly></label>');
    if (!parentOnly && info.login_email) rows.push('<label>Student login email<input value="' + esc(info.login_email) + '" readonly></label>');
    if (!parentOnly && info.temporary_password) rows.push('<label>Student password<input type="text" value="' + esc(info.temporary_password) + '" readonly autocomplete="off"></label>');
    if (!parentOnly) rows.push('<label>Student portal<input value="https://theodoreweto.github.io/student-portal/" readonly></label>');
    var pa = res && res.parent_access;
    if (pa && pa.issued) {
      rows.push('<label>Parent login email<input value="' + esc(pa.email) + '" readonly></label>');
      rows.push('<label>Parent password<input type="text" value="' + esc(pa.password) + '" readonly autocomplete="off"></label>');
      rows.push('<label>Parent portal<input value="' + esc(pa.login_url || 'https://theodoreweto.github.io/student-portal/parent/') + '" readonly></label>');
    } else if (!parentOnly) {
      rows.push('<p class="muted" style="margin:8px 0;">' + esc((pa && pa.reason) || 'No parent login was issued because no guardian email was provided.') + '</p>');
    }
    body.innerHTML = rows.join('');
    var wa = $('whatsappStudentCredentialsLink');
    if (wa) {
      var digits = String(info.phone || info.guardian_phone || '').replace(/[^0-9]/g, '');
      if (digits) {
        wa.href = 'https://wa.me/' + digits + '?text=' + encodeURIComponent(pendingCredentialNotice);
        wa.removeAttribute('aria-disabled'); wa.style.pointerEvents = ''; wa.style.opacity = ''; wa.title = '';
      } else {
        wa.removeAttribute('href'); wa.setAttribute('aria-disabled', 'true');
        wa.style.pointerEvents = 'none'; wa.style.opacity = '.5'; wa.title = 'No phone number on record';
      }
    }
    var mail = $('emailStudentCredentialsLink');
    if (mail) {
      mail.href = 'mailto:' + encodeURIComponent(info.contact_email || info.guardian_email || '') +
        '?subject=' + encodeURIComponent('Anlo Technical Institute — Student & parent portal login') +
        '&body=' + encodeURIComponent(pendingCredentialNotice);
    }
    dlg.showModal();
  }

  function openResubmitStudentDialog(requestId) {
    var dlg = $('resubmitStudentDialog'); if (!dlg || typeof dlg.showModal !== 'function') return;
    var r = (window.__hodStudentRequests || []).find(function (x) { return x.id === requestId; });
    if (!r) { toast('Request not found.'); return; }
    setMsg('resubmitStudentMessage', '', false);
    if ($('resubmitRequestId')) $('resubmitRequestId').value = r.id;
    if ($('resubmitFullName')) $('resubmitFullName').value = r.full_name || '';
    if ($('resubmitClass')) $('resubmitClass').value = r.class_name || '';
    if ($('resubmitGuardianPhone')) $('resubmitGuardianPhone').value = r.guardian_phone || '';
    if ($('resubmitNotes')) $('resubmitNotes').value = r.notes || '';
    dlg.showModal();
  }
  function closeResubmitStudentDialog() {
    var dlg = $('resubmitStudentDialog');
    if (dlg && dlg.open) dlg.close();
    setMsg('resubmitStudentMessage', '', false);
  }
  async function submitResubmitStudent(e) {
    e.preventDefault();
    var btn = e.target.querySelector('button[type="submit"]');
    setMsg('resubmitStudentMessage', '', false);
    if (btn) btn.disabled = true;
    try {
      await invoke('resubmit_student_request', {
        request_id: (($('resubmitRequestId') || {}).value || '').trim(),
        full_name: (($('resubmitFullName') || {}).value || '').trim(),
        class_name: (($('resubmitClass') || {}).value || '').trim() || null,
        guardian_phone: (($('resubmitGuardianPhone') || {}).value || '').trim() || null,
        notes: (($('resubmitNotes') || {}).value || '').trim() || null
      });
      closeResubmitStudentDialog();
      toast('Student request resubmitted for admin approval.');
      await loadStudentRequests();
      await loadHodNotifications();
    } catch (err) {
      console.error(err);
      setMsg('resubmitStudentMessage', err.message || 'Could not resubmit student request.', true);
    } finally { if (btn) btn.disabled = false; }
  }

  document.querySelectorAll('dialog.edit-record-dialog').forEach(function (dlg) {
    dlg.addEventListener('click', function (ev) { if (ev.target === dlg && dlg.open) dlg.close(); });
  });
  document.addEventListener('DOMContentLoaded', function () {
    initPasswordToggles(document);
    $('loginForm').addEventListener('submit', login);
    $('logoutButton').addEventListener('click', logout);
    $('sidebarToggle').addEventListener('click', function(){ $('sidebar').classList.contains('is-open') ? closeSidebar() : openSidebar(); });
    $('sidebarBackdrop').addEventListener('click', closeSidebar);
    document.querySelectorAll('[data-nav]').forEach(function (b) { b.addEventListener('click', function(){ setView(b.getAttribute('data-nav')); }); });
    document.querySelectorAll('[data-sidebar-group]').forEach(function (group) {
      var toggle = group.querySelector('.sidebar-group-toggle');
      if (toggle) toggle.addEventListener('click', function () { var key = group.getAttribute('data-sidebar-group'); collapsedSidebarGroups[key] = !collapsedSidebarGroups[key]; applySidebarGroups(); saveSidebarGroups(); });
    });
    applySidebarGroups();
    document.querySelectorAll('[data-go]').forEach(function (b) { b.addEventListener('click', function(){ setView(b.getAttribute('data-go')); }); });
    var assignTeacherForm = $('assignTeacherForm'); if (assignTeacherForm) assignTeacherForm.addEventListener('submit', submitTeacherAssignment);
    var teachersRows = $('teachersRows'); if (teachersRows) teachersRows.addEventListener('click', function(e){
      var profileBtn = e.target.closest('[data-teacher-profile]');
      if (profileBtn) { openTeacherProfile(profileBtn.getAttribute('data-teacher-profile')); return; }
      var btn = e.target.closest('[data-remove-assignment]');
      if (btn) removeTeacherAssignment(btn.getAttribute('data-remove-assignment'));
    });
    var approvedTeachersRows = $('approvedTeachersRows'); if (approvedTeachersRows) approvedTeachersRows.addEventListener('click', function(e){
      var profileBtn = e.target.closest('[data-teacher-profile]');
      if (profileBtn) { openTeacherProfile(profileBtn.getAttribute('data-teacher-profile')); return; }
      var deleteBtn = e.target.closest('[data-teacher-delete]');
      if (deleteBtn) deleteTeacher(deleteBtn.getAttribute('data-teacher-delete'));
    });
    var hodPhotoInput = $('hodPhotoInput'); if (hodPhotoInput) hodPhotoInput.addEventListener('change', handleHodPhotoChange);
    var hodRemovePhotoBtn = $('hodRemovePhotoBtn'); if (hodRemovePhotoBtn) hodRemovePhotoBtn.addEventListener('click', removeHodPhoto);
    var closeTeacherProfileBtn = $('closeTeacherProfileBtn'); if (closeTeacherProfileBtn) closeTeacherProfileBtn.addEventListener('click', closeTeacherProfile);
    var teacherProfileModal = $('teacherProfileModal'); if (teacherProfileModal) teacherProfileModal.addEventListener('click', function(e){ if (e.target === teacherProfileModal) closeTeacherProfile(); });
    var createClassForm = $('createClassForm'); if (createClassForm) createClassForm.addEventListener('submit', saveClass);
    var editClassForm = $('editClassForm'); if (editClassForm) editClassForm.addEventListener('submit', handleEditClass);
    var cancelClassEditBtn = $('cancelClassEditBtn'); if (cancelClassEditBtn) cancelClassEditBtn.addEventListener('click', closeEditClassDialog);
    var closeEditClassBtn = $('closeEditClassBtn'); if (closeEditClassBtn) closeEditClassBtn.addEventListener('click', closeEditClassDialog);
    var studentRequestForm = $('studentRequestForm'); if (studentRequestForm) studentRequestForm.addEventListener('submit', createStudent);
    var submitStudentRequestBtn = $('submitStudentRequestBtn'); if (submitStudentRequestBtn) submitStudentRequestBtn.addEventListener('click', submitStudentRequest);
    var editStudentForm = $('editStudentForm'); if (editStudentForm) editStudentForm.addEventListener('submit', saveStudentEdit);
    var closeEditStudentBtn = $('closeEditStudentBtn'); if (closeEditStudentBtn) closeEditStudentBtn.addEventListener('click', closeEditStudentDialog);
    var cancelStudentEditBtn = $('cancelStudentEditBtn'); if (cancelStudentEditBtn) cancelStudentEditBtn.addEventListener('click', closeEditStudentDialog);
    var closeStudentCredentialBtn = $('closeStudentCredentialBtn'); if (closeStudentCredentialBtn) closeStudentCredentialBtn.addEventListener('click', function(){ var d=$('studentCredentialDialog'); if(d && d.open) d.close(); });
    var copyStudentCredentialBtn = $('copyStudentCredentialBtn'); if (copyStudentCredentialBtn) copyStudentCredentialBtn.addEventListener('click', async function(){
      try { await navigator.clipboard.writeText(pendingCredentialNotice); toast('Notice copied. Share it privately.'); }
      catch (err) { toast('Copy failed. Select and copy the notice manually.'); }
    });
    var printStudentCredentialBtn = $('printStudentCredentialBtn'); if (printStudentCredentialBtn) printStudentCredentialBtn.addEventListener('click', function(){ window.print(); });
    var closeResubmitStudentBtn = $('closeResubmitStudentBtn'); if (closeResubmitStudentBtn) closeResubmitStudentBtn.addEventListener('click', closeResubmitStudentDialog);
    var cancelResubmitStudentBtn = $('cancelResubmitStudentBtn'); if (cancelResubmitStudentBtn) cancelResubmitStudentBtn.addEventListener('click', closeResubmitStudentDialog);
    var resubmitStudentForm = $('resubmitStudentForm'); if (resubmitStudentForm) resubmitStudentForm.addEventListener('submit', submitResubmitStudent);
    $('studentSearch').addEventListener('input', renderStudents);
    $('studentClassFilter').addEventListener('change', renderStudents);
    $('resClass').addEventListener('change', function(){ fillResultSubjects(); fillResultSemesters(); });
    $('resSubject').addEventListener('change', fillResultSemesters);
    $('loadResultsBtn').addEventListener('click', loadResults);
    var submitResultsBtn = $('submitResultsBtn'); if (submitResultsBtn) submitResultsBtn.addEventListener('click', submitResultsToAdmin);
    var refreshBatchesBtn = $('refreshBatchesBtn'); if (refreshBatchesBtn) refreshBatchesBtn.addEventListener('click', function(){ loadBatches().catch(function(){}); });
    var markAllHodNotificationsBtn = $('markAllHodNotificationsBtn'); if (markAllHodNotificationsBtn) markAllHodNotificationsBtn.addEventListener('click', async function(){ try { await invoke('mark_all_notifications_read', {}); await loadHodNotifications(); toast('Notifications marked as read.'); } catch(e){ toast(e.message||'Could not mark notifications read.'); } });
    var hodPasswordForm = $('hodPasswordForm'); if (hodPasswordForm) hodPasswordForm.addEventListener('submit', async function(ev){
      ev.preventDefault(); var btn = $('hodPasswordBtn'); setMsg('hodPasswordMessage','',false);
      var p1 = (($('hodNewPassword')||{}).value||''); var p2 = (($('hodConfirmPassword')||{}).value||'');
      if (p1.length < 8) { setMsg('hodPasswordMessage','Password must be at least 8 characters.',true); return; }
      if (p1 !== p2) { setMsg('hodPasswordMessage','Passwords do not match.',true); return; }
      if (btn) btn.disabled = true;
      try { await invoke('change_password', { new_password: p1 }); hodPasswordForm.reset(); setMsg('hodPasswordMessage','Password updated.',false); toast('Password updated.'); }
      catch(err){ console.error(err); setMsg('hodPasswordMessage', err.message || 'Could not update password.', true); }
      finally { if (btn) btn.disabled = false; }
    });
    var reviewBtn = $('reviewResultsBtn');
    if (reviewBtn) reviewBtn.addEventListener('click', function(){ doResultAction('set_under_review', { btnId:'reviewResultsBtn', pending:'Marking under review…', success:'Marked under review' }); });
    var approveBtn = $('approveResultsBtn');
    if (approveBtn) approveBtn.addEventListener('click', function(){ doResultAction('approve_results', { btnId:'approveResultsBtn', pending:'Approving results…', success:'Approved', confirm:'Approve all submitted/rejected results for this class/subject/semester? You can then submit them to the administrator.' }); });
    var rejectBtn = $('rejectResultsBtn');
    if (rejectBtn) rejectBtn.addEventListener('click', function(){ doResultAction('reject_results', { btnId:'rejectResultsBtn', pending:'Rejecting results…', success:'Rejected', requireComment:true, confirm:'Reject these results and send them back to the teacher? A reason is required.' }); });
  document.addEventListener('click', function (e) {
      var batchApprove = e.target.closest && e.target.closest('[data-batch-approve]');
      if (batchApprove) { e.preventDefault(); reviewBatch(batchApprove.getAttribute('data-batch-approve'), 'approve'); return; }
      var batchReturn = e.target.closest && e.target.closest('[data-batch-return]');
      if (batchReturn) { e.preventDefault(); reviewBatch(batchReturn.getAttribute('data-batch-return'), 'return'); return; }
      var btn = e.target.closest && e.target.closest('[data-view-student]');
      if (btn) { e.preventDefault(); openStudentModal(); viewStudentProfile(btn.getAttribute('data-view-student')); }
      if (e.target && e.target.id === 'closeStudentProfileBtn') closeStudentModal();
      if (e.target && e.target.id === 'studentProfileModal') closeStudentModal();
      var rs = e.target.closest && e.target.closest('[data-resubmit-student]');
      if (rs) { openResubmitStudentDialog(rs.getAttribute('data-resubmit-student')); return; }
      var editStudent = e.target.closest && e.target.closest('[data-edit-student]');
      if (editStudent) { openEditStudentDialog(editStudent.getAttribute('data-edit-student')); return; }
      var readNote = e.target.closest && e.target.closest('[data-hod-read-notification]');
      if (readNote) { invoke('mark_notification_read', { notification_id: readNote.getAttribute('data-hod-read-notification') }).then(loadHodNotifications).catch(function(err){ toast(err.message||'Could not mark read.'); }); return; }
      var editClass = e.target.closest && e.target.closest('[data-edit-class]');
      if (editClass) {
        var id = editClass.getAttribute('data-edit-class');
        var c = (departmentClasses || []).find(function(x){ return x.id === id; });
        if (c) openEditClassDialog(c);
        return;
      }
      var statusBtn = e.target.closest && e.target.closest('[data-class-status]');
      if (statusBtn) {
        var classId = statusBtn.getAttribute('data-class-id');
        var nextStatus = statusBtn.getAttribute('data-class-status');
        if (!classId || !nextStatus) return;
        statusBtn.disabled = true;
        invoke('set_class_status', { class_id: classId, status: nextStatus }).then(function(){ toast('Class status updated.'); return loadClasses(); })
          .catch(function(err){ console.error(err); toast(err.message || 'Could not update class status.'); })
          .finally(function(){ statusBtn.disabled = false; });
        return;
      }
    });
    restoreSession();
  });
})();
