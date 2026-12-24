(function () {
  'use strict';
  var config = window.ATI_ADMISSIONS_SUPABASE_CONFIG || window.ATI_SUPABASE_CONFIG || window.ATI_SUPABASE || {};
  var client = config.url && config.publishableKey && window.supabase ? window.supabase.createClient(config.url, config.publishableKey) : null;
  var classes = [];
  var students = [];
  var academicOptions = { departments: [], classes: [], terms: [], academic_years: [] };

  function $(id) { return document.getElementById(id); }
  function setMsg(id, text, isError) {
    var el = $(id); if (!el) return;
    el.textContent = text || '';
    el.classList.toggle('error', !!isError);
  }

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
  function toast(msg) {
    var el = $('toast'); if (!el) return;
    el.textContent = msg; el.classList.add('show');
    clearTimeout(el._t); el._t = setTimeout(function () { el.classList.remove('show'); }, 2800);
  }
  function escapeHtml(v) { return String(v || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }

  async function invoke(action, payload) {
    var result = await client.functions.invoke('teachers-admin', { body: Object.assign({ action: action }, payload || {}) });
    if (result.error) {
      var detail = result.data && result.data.error;
      if (!detail && result.error.context && typeof result.error.context.json === 'function') {
        try { var b = await result.error.context.json(); detail = b && b.error; } catch (e) {}
      }
      throw new Error(detail || result.error.message || 'Request failed.');
    }
    if (result.data && result.data.error) throw new Error(result.data.error);
    return result.data;
  }

  function openSidebar() { var s=$('sidebar'), b=$('sidebarBackdrop'); if(s) s.classList.add('is-open'); if(b) b.hidden=false; }
  function closeSidebar() { var s=$('sidebar'), b=$('sidebarBackdrop'); if(s) s.classList.remove('is-open'); if(b) b.hidden=true; }

  var SIDEBAR_STATE_KEY = 'atiTeacherSidebarGroups';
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
    if (group && collapsedSidebarGroups[group.getAttribute('data-sidebar-group')]) {
      collapsedSidebarGroups[group.getAttribute('data-sidebar-group')] = false; applySidebarGroups(); saveSidebarGroups();
    }
  }

  function setView(view) {
    ensureSidebarGroupVisible(view);
    document.querySelectorAll('[data-view]').forEach(function (v) { v.hidden = v.getAttribute('data-view') !== view; });
    document.querySelectorAll('[data-nav]').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-nav') === view); });
    var titles = {
      overview: ['Overview', 'Your classes, students, and tasks at a glance.'],
      classes: ['My classes', 'Classes and subjects assigned to you.'],
      scores: ['Enter scores', 'Record assessment scores for your students.'],
      students: ['Students', 'View students in your assigned classes.'],
      profile: ['My profile', 'Your teacher account details.'],
      'data-manager': ['Data & recycle bin', 'Edit or delete records in your workspace, then recover or permanently delete items from the recycle bin.']
    };
    var t = titles[view] || titles.overview;
    $('viewTitle').textContent = t[0]; $('viewDesc').textContent = t[1];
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
      $('ovClasses').textContent = String(d.classes_count || 0);
      $('ovStudents').textContent = String(d.students_count || 0);
      $('ovPending').textContent = String(d.pending_scores || 0);
      $('ovTerm').textContent = d.current_term || '—';
      classes = d.classes || [];
      students = d.students || [];
      academicOptions = {
        departments: d.departments || [],
        classes: (d.classes || []).map(function (c) { return c.class_name; }).filter(Boolean),
        terms: d.terms || [],
        academic_years: d.academic_years || [],
      };
      renderClasses();
      renderStudents();
      fillScoreSelectors();
      var email = (d.teacher && d.teacher.email) || '';
      $('profileEmail').textContent = email || '—';
      $('sidebarTeacherEmail').textContent = email;
    } catch (e) {
      console.error(e);
      setMsg('classesMessage', e.message || 'Could not load teacher data.', true);
    }
  }

  function renderClasses() {
    var tbody = $('classesRows');
    if (!classes.length) { tbody.innerHTML = '<tr><td colspan="4" class="muted">No classes assigned yet. Ask the admin to assign classes to your account.</td></tr>'; return; }
    tbody.innerHTML = classes.map(function (c) {
      return '<tr><td>' + escapeHtml(c.class_name) + '</td><td>' + escapeHtml(c.subject) + '</td><td>' + escapeHtml(String(c.student_count || 0)) + '</td><td>' + escapeHtml(c.term || '—') + '</td></tr>';
    }).join('');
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
    if (!list.length) { tbody.innerHTML = '<tr><td colspan="5" class="muted">No students to show.</td></tr>'; return; }
    tbody.innerHTML = list.map(function (s) {
      return '<tr><td>' + escapeHtml(s.full_name) + '</td><td>' + escapeHtml(s.student_id) + '</td><td>' + escapeHtml(s.class_name || '') + '</td><td>' + escapeHtml(s.programme || '') + '</td><td><button type="button" class="button button-outline btn-sm" data-student-profile="'+escapeHtml(s.user_id)+'">View</button></td></tr>';
    }).join('');
    tbody.querySelectorAll('[data-student-profile]').forEach(function(btn){ btn.addEventListener('click', function(){ openStudentProfile(btn.getAttribute('data-student-profile')); }); });
  }

  function assignedDepartments() {
    return [...new Set(classes.map(function (c) { return String(c.department || '').trim(); }).filter(Boolean))].sort();
  }

  function subjectsForDepartments(departments) {
    var allowAll = !departments || !departments.length;
    var out = [];
    (academicOptions.departments || []).forEach(function (d) {
      if (!allowAll && departments.indexOf(d.name) === -1) return;
      (d.subjects || []).forEach(function (s) {
        if (!out.some(function (x) { return x.name === s.name && x.department === d.name; })) {
          out.push({ name: s.name, code: s.code || '', department: d.name });
        }
      });
    });
    // Include subjects from legacy assignments when department records are unavailable.
    classes.forEach(function (c) {
      if (c.subject && (allowAll || !c.department || departments.indexOf(c.department) !== -1)) {
        if (!out.some(function (x) { return x.name === c.subject; })) out.push({ name: c.subject, code: '', department: c.department || '' });
      }
    });
    return out.sort(function (a, b) { return a.name.localeCompare(b.name); });
  }

  function fillScoreSelectors() {
    var year = $('scoreYear'); var dept = $('scoreDepartment');
    var cls = $('scoreClass'); var sub = $('scoreSubject'); var term = $('scoreTerm');
    var prevYear = year && year.value;
    var prevDept = dept && dept.value;
    var prevClass = cls && cls.value;
    var prevTerm = term && term.value;
    var prevSub = sub && sub.value;

    if (year) {
      var years = [...new Set((academicOptions.academic_years || []).concat(
        classes.map(function (c) { return c.academic_year || ''; })
      ).filter(Boolean))].sort();
      year.innerHTML = '<option value="">Select academic year</option>' +
        years.map(function (y) { return '<option value="' + escapeHtml(y) + '">' + escapeHtml(y) + '</option>'; }).join('');
      if (prevYear && years.indexOf(prevYear) !== -1) year.value = prevYear;
    }
    if (dept) {
      var depts = assignedDepartments();
      dept.innerHTML = '<option value="">All assigned departments</option>' +
        depts.map(function (d) { return '<option value="' + escapeHtml(d) + '">' + escapeHtml(d) + '</option>'; }).join('');
      if (prevDept && depts.indexOf(prevDept) !== -1) dept.value = prevDept;
    }
    if (cls) {
      var seen = {}; cls.innerHTML = '<option value="">Select class</option>';
      classes.forEach(function (c) {
        if (c.class_name && !seen[c.class_name]) {
          seen[c.class_name] = true;
          cls.innerHTML += '<option value="'+escapeHtml(c.class_name)+'">'+escapeHtml(c.class_name)+(c.department ? ' · '+escapeHtml(c.department) : '')+'</option>';
        }
      });
      if (prevClass && seen[prevClass]) cls.value = prevClass;
    }
    if (term) {
      var terms = [...new Set((academicOptions.terms || []).concat(
        classes.map(function (c) { return c.term || ''; }),
        ['First Term', 'Second Term', 'Third Term']
      ).filter(Boolean))].sort();
      term.innerHTML = '<option value="">Select term</option>' +
        terms.map(function (t) { return '<option value="' + escapeHtml(t) + '">' + escapeHtml(t) + '</option>'; }).join('');
      if (prevTerm && terms.indexOf(prevTerm) !== -1) term.value = prevTerm;
    }
    var cf = $('studentClassFilter');
    if (cf) {
      var seenC = {}; cf.innerHTML = '<option value="all">All classes</option>';
      classes.forEach(function(c){ if (c.class_name && !seenC[c.class_name]) { seenC[c.class_name]=true; cf.innerHTML += '<option value="'+escapeHtml(c.class_name)+'">'+escapeHtml(c.class_name)+'</option>'; } });
    }
    fillSubjectsForClass();
    if (sub && prevSub) {
      var found = Array.prototype.some.call(sub.options, function (o) { return o.value === prevSub; });
      if (found) sub.value = prevSub;
    }
  }

  function fillSubjectsForClass() {
    var cls = $('scoreClass'); var deptSel = $('scoreDepartment'); var sub = $('scoreSubject');
    if (!cls || !sub) return;
    var val = cls.value;
    var classRows = classes.filter(function (c) { return !val || c.class_name === val; });
    var departments = deptSel && deptSel.value ? [deptSel.value] : [...new Set(classRows.map(function (c) { return c.department || ''; }).filter(Boolean))];
    var subjects = subjectsForDepartments(departments);
    if (val) {
      // Also keep explicit assigned subjects for the selected class.
      classRows.forEach(function (c) {
        if (c.subject && !subjects.some(function (s) { return s.name === c.subject; })) subjects.push({ name: c.subject, code: '', department: c.department || '' });
      });
      subjects.sort(function (a, b) { return a.name.localeCompare(b.name); });
    }
    sub.innerHTML = '<option value="">Select subject</option>' +
      subjects.map(function (s) {
        return '<option value="' + escapeHtml(s.name) + '">' + escapeHtml(s.name) + (s.code ? ' (' + escapeHtml(s.code) + ')' : '') + '</option>';
      }).join('');
  }

  function statusBadge(status) {
    var map = { draft:['Draft','#6b7280'], submitted:['Submitted','#2563eb'], under_review:['Under review','#d97706'], rejected:['Rejected','#dc2626'], approved:['Approved','#059669'], published:['Published','#0f766e'] };
    var s = map[status] || map.draft;
    return '<span style="display:inline-block;padding:3px 8px;border-radius:999px;font-size:11px;font-weight:700;background:'+s[1]+'1a;color:'+s[1]+';">'+s[0]+'</span>';
  }

  async function loadScores() {
    var cls = $('scoreClass').value; var sub = $('scoreSubject').value; var term = $('scoreTerm').value;
    if (!cls || !sub || !term) { $('scoresRows').innerHTML = '<tr><td colspan="7" class="muted">Select a class, subject, and term.</td></tr>'; $('saveScoresBtn').disabled = true; $('submitScoresBtn').disabled = true; return; }
    setMsg('scoresMessage', 'Loading students…', false);
    try {
      var res = await invoke('list_scores', { class_name: cls, subject: sub, term_name: term });
      var rows = res.rows || [];
      var canEdit = rows.some(function(r){ return !r.status || r.status === 'draft' || r.status === 'rejected'; });
      $('saveScoresBtn').disabled = rows.length === 0;
      $('submitScoresBtn').disabled = rows.length === 0;
      if (!rows.length) { $('scoresRows').innerHTML = '<tr><td colspan="7" class="muted">No students found for this class.</td></tr>'; setMsg('scoresMessage','',false); return; }
      $('scoresRows').innerHTML = rows.map(function (r) {
        var st = r.status || 'draft';
        var locked = !(st === 'draft' || st === 'rejected' || st === 'submitted');
        var note = r.review_comment ? '<div style="font-size:11px;color:#b45309;margin-top:4px;">HOD: '+escapeHtml(r.review_comment)+'</div>' : '';
        return '<tr data-user-id="'+escapeHtml(r.user_id)+'" data-term-id="'+escapeHtml(r.term_id||'')+'" data-status="'+escapeHtml(st)+'">' +
          '<td>'+escapeHtml(r.full_name) + note + '</td><td>'+escapeHtml(r.student_id)+'</td>' +
          '<td><input type="number" min="0" max="30" step="0.5" class="score-in ca" value="'+(r.assessment_score==null?'':escapeHtml(String(r.assessment_score)))+'" style="width:90px" '+(locked?'disabled':'')+'></td>' +
          '<td><input type="number" min="0" max="70" step="0.5" class="score-in ex" value="'+(r.examination_score==null?'':escapeHtml(String(r.examination_score)))+'" style="width:90px" '+(locked?'disabled':'')+'></td>' +
          '<td class="total-cell">'+(r.score==null?'—':escapeHtml(String(r.score)))+'</td>' +
          '<td>'+statusBadge(st)+'</td>' +
          '<td><button type="button" class="button button-outline btn-sm" data-view-profile="'+escapeHtml(r.user_id)+'">View</button></td></tr>';
      }).join('');
      $('scoresRows').querySelectorAll('input').forEach(function(inp){ inp.addEventListener('input', recalcTotals); });
      $('scoresRows').querySelectorAll('[data-view-profile]').forEach(function(btn){ btn.addEventListener('click', function(){ openStudentProfile(btn.getAttribute('data-view-profile')); }); });
      recalcTotals();
      setMsg('scoresMessage', rows.length + ' student(s) loaded. ' + (canEdit ? 'Draft/rejected rows can be edited.' : 'No editable draft rows.'), false);
    } catch (e) { console.error(e); setMsg('scoresMessage', e.message || 'Could not load scores.', true); }
  }

  function recalcTotals() {
    $('scoresRows').querySelectorAll('tr[data-user-id]').forEach(function (tr) {
      var ca = tr.querySelector('.ca').value; var ex = tr.querySelector('.ex').value;
      var caN = ca === '' ? null : Number(ca); var exN = ex === '' ? null : Number(ex);
      var total = (caN!=null && !isNaN(caN) && exN!=null && !isNaN(exN)) ? (caN+exN) : null;
      tr.querySelector('.total-cell').textContent = total == null ? '—' : String(total);
    });
  }

  function collectScorePayload() {
    var sub = $('scoreSubject').value; var term = $('scoreTerm').value; var cls = $('scoreClass').value;
    var payload = [];
    $('scoresRows').querySelectorAll('tr[data-user-id]').forEach(function (tr) {
      var ca = tr.querySelector('.ca').value; var ex = tr.querySelector('.ex').value;
      payload.push({
        user_id: tr.getAttribute('data-user-id'),
        term_id: tr.getAttribute('data-term-id') || null,
        class_name: cls, subject: sub, term_name: term,
        assessment_score: ca === '' ? null : Number(ca),
        examination_score: ex === '' ? null : Number(ex)
      });
    });
    return { cls: cls, sub: sub, term: term, rows: payload };
  }

  async function saveScores(submitForReview) {
    var p = collectScorePayload();
    if (!p.sub || !p.term || !p.cls || !p.rows.length) return;
    if (submitForReview) {
      var missing = p.rows.some(function(r){ return r.assessment_score === null || isNaN(r.assessment_score) || r.examination_score === null || isNaN(r.examination_score); });
      if (missing) { setMsg('scoresMessage', 'Fill all class and exam scores before submitting for review.', true); return; }
      if (!confirm('Submit these results to the HOD for review? You can only edit again if the HOD rejects them.')) return;
    }
    var saveBtn = $('saveScoresBtn'); var submitBtn = $('submitScoresBtn');
    saveBtn.disabled = true; submitBtn.disabled = true;
    setMsg('scoresMessage', submitForReview ? 'Submitting results…' : 'Saving draft…', false);
    try {
      await invoke(submitForReview ? 'submit_scores' : 'save_scores', { rows: p.rows });
      toast(submitForReview ? 'Results submitted for HOD review.' : 'Draft saved.');
      setMsg('scoresMessage', submitForReview ? 'Results submitted for HOD review.' : 'Draft saved.', false);
      await loadScores();
    } catch (e) { console.error(e); setMsg('scoresMessage', e.message || 'Could not save scores.', true); }
    finally { saveBtn.disabled = false; submitBtn.disabled = false; }
  }

  async function openStudentProfile(userId) {
    var modal = $('profileModal'); var body = $('profileModalBody');
    if (!modal || !body) return;
    body.textContent = 'Loading profile…'; modal.style.display = 'flex';
    try {
      var res = await invoke('get_student_profile', { user_id: userId });
      var p = res.profile || {};
      var photo = p.avatar_url ? '<img src="'+escapeHtml(p.avatar_url)+'" alt="Student photo" style="width:96px;height:96px;object-fit:cover;border-radius:12px;border:1px solid #e5e7eb;">' : '<div style="width:96px;height:96px;border-radius:12px;background:#f3f4f6;display:flex;align-items:center;justify-content:center;color:#6b7280;font-weight:700;">No photo</div>';
      body.innerHTML = '<div style="display:flex;gap:16px;align-items:flex-start;flex-wrap:wrap;">'+photo+'<div style="flex:1;min-width:240px;">'
        + '<div style="font-size:18px;font-weight:700;">'+escapeHtml(p.full_name||'—')+'</div>'
        + '<div class="muted" style="margin-top:4px;">'+escapeHtml(p.student_id||'')+'</div></div></div>'
        + '<div class="detail-grid" style="margin-top:16px;">'
        + detail('Gender', p.gender) + detail('Class / Form', p.form) + detail('Programme', p.programme)
        + detail('Department', p.department) + detail('Current level', p.current_level) + detail('House', p.house)
        + detail('Academic year / Admission', p.admission_date) + detail('Year of completion', p.year_of_completion)
        + detail('Hometown', p.hometown) + detail('Contact email', p.contact_email)
        + '</div><p class="muted" style="margin-top:12px;font-size:12px;">Read-only view. Student records are managed by authorized admin staff.</p>';
    } catch (e) { console.error(e); body.innerHTML = '<p class="message error">'+escapeHtml(e.message || 'Could not load profile.')+'</p>'; }
  }
  function detail(label, value) { return '<div class="detail-item"><small>'+escapeHtml(label)+'</small><div>'+escapeHtml(value == null || value === '' ? '—' : String(value))+'</div></div>'; }

  function showDashboard(teacher) {
    $('loginPanel').hidden = true; $('dashboardPanel').hidden = false;
    $('teacherIdentity').textContent = teacher.full_name || 'Teacher';
    $('teacherIdentity').hidden = false; $('logoutButton').hidden = false; $('sidebarToggle').hidden = false;
    $('profileEmail').textContent = teacher.email || '';
    $('sidebarTeacherEmail').textContent = teacher.email || '';
    loadDashboard();
  }
  function showLogin() {
    $('loginPanel').hidden = false; $('dashboardPanel').hidden = true;
    $('teacherIdentity').hidden = true; $('logoutButton').hidden = true; $('sidebarToggle').hidden = true;
    closeSidebar();
  }

  async function restoreSession() {
    if (!client) { setMsg('loginError','Portal is not configured.', true); return; }
    var { data } = await client.auth.getSession();
    var session = data && data.session;
    if (!session) { showLogin(); return; }
    try {
      var res = await invoke('me', {});
      if (res && res.teacher) showDashboard(res.teacher); else showLogin();
    } catch (e) { console.error(e); showLogin(); }
  }

  async function login(ev) {
    ev.preventDefault();
    var btn = $('loginButton'); btn.disabled = true; setMsg('loginError','',false);
    try {
      var email = $('teacherEmail').value.trim(); var password = $('teacherPassword').value;
      var { data, error } = await client.auth.signInWithPassword({ email: email, password: password });
      if (error) throw error;
      var res = await invoke('me', {});
      if (!res || !res.teacher) { await client.auth.signOut(); throw new Error('This account is not a teacher account.'); }
      showDashboard(res.teacher);
      $('loginForm').reset();
    } catch (e) { console.error(e); setMsg('loginError', e.message || 'Could not sign in.', true); }
    finally { btn.disabled = false; }
  }

  async function logout() { try { await client.auth.signOut(); } catch(e){} showLogin(); }

  document.addEventListener('DOMContentLoaded', function () {
    initPasswordToggles(document);
    $('loginForm').addEventListener('submit', login);
    function showAuthPanel(which) {
      ['teacherAuthLogin', 'teacherAuthRegister', 'teacherForgotPanel', 'teacherPendingPanel'].forEach(function (id) {
        var el = $(id); if (el) el.hidden = (id !== which);
      });
      setMsg('loginError','',false); setMsg('teacherRegisterMessage','',false); setMsg('teacherForgotMessage','',false);
    }
    var showReg = $('showTeacherRegisterBtn'); if (showReg) showReg.addEventListener('click', function(){ showAuthPanel('teacherAuthRegister'); });
    var showLogin = $('showTeacherLoginBtn'); if (showLogin) showLogin.addEventListener('click', function(){ showAuthPanel('teacherAuthLogin'); });
    var pendingBack = $('teacherPendingBackBtn'); if (pendingBack) pendingBack.addEventListener('click', function(){ showAuthPanel('teacherAuthLogin'); });
    var showForgot = $('showTeacherForgotBtn'); if (showForgot) showForgot.addEventListener('click', function(){ showAuthPanel('teacherForgotPanel'); });
    var showLoginFromForgot = $('showTeacherLoginFromForgotBtn'); if (showLoginFromForgot) showLoginFromForgot.addEventListener('click', function(){ showAuthPanel('teacherAuthLogin'); });
    var forgotForm = $('teacherForgotForm'); if (forgotForm) forgotForm.addEventListener('submit', async function(ev){
      ev.preventDefault(); setMsg('teacherForgotMessage','',false);
      var btn = $('teacherForgotBtn'); if (btn) btn.disabled = true;
      try {
        var email = ($('forgotTeacherEmail').value || '').trim();
        var redirectTo = window.location.origin + window.location.pathname;
        var { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: redirectTo });
        if (error) throw error;
        setMsg('teacherForgotMessage', 'If an account exists for that email, a password reset link has been sent.', false);
      } catch (err) { console.error(err); setMsg('teacherForgotMessage', err.message || 'Could not send reset link.', true); }
      finally { if (btn) btn.disabled = false; }
    });
    var regForm = $('teacherRegisterForm'); if (regForm) regForm.addEventListener('submit', async function(ev){
      ev.preventDefault(); setMsg('teacherRegisterMessage','',false);
      var btn = $('teacherRegisterBtn');
      var fullName = ($('regTeacherName').value || '').trim();
      var staffId = ($('regTeacherStaffId').value || '').trim();
      var email = ($('regTeacherEmail').value || '').trim();
      var phone = ($('regTeacherPhone').value || '').trim();
      var password = $('regTeacherPassword').value || '';
      var confirm = $('regTeacherConfirmPassword').value || '';
      if (password.length < 8) { setMsg('teacherRegisterMessage','Password must be at least 8 characters.', true); return; }
      if (password !== confirm) { setMsg('teacherRegisterMessage','Passwords do not match.', true); return; }
      if (btn) btn.disabled = true;
      try {
        var res = await client.functions.invoke('teachers-admin', { body: { action: 'register_teacher', full_name: fullName, staff_id: staffId || null, email: email, phone: phone || null, password: password } });
        if (res.error) { var detail = res.data && res.data.error; if (!detail && res.error.context && typeof res.error.context.json === 'function') { try { var b = await res.error.context.json(); detail = b && b.error; } catch(_){ } } throw new Error(detail || res.error.message || 'Registration failed.'); }
        if (res.data && res.data.error) throw new Error(res.data.error);
        try { await client.auth.signOut({ scope: 'local' }); } catch(_){ }
        regForm.reset();
        var pm = $('teacherPendingMessage'); if (pm) pm.textContent = (res.data && res.data.message) || 'Your account has been created successfully and is awaiting administrator approval.';
        $('teacherAuthLogin').hidden=true; $('teacherAuthRegister').hidden=true; $('teacherPendingPanel').hidden=false;
      } catch (err) { console.error(err); setMsg('teacherRegisterMessage', err.message || 'Registration failed.', true); }
      finally { if (btn) btn.disabled = false; }
    });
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
    $('studentSearch').addEventListener('input', renderStudents);
    $('studentClassFilter').addEventListener('change', renderStudents);
    var scoreYear = $('scoreYear'); if (scoreYear) scoreYear.addEventListener('change', function(){ fillScoreSelectors(); });
    var scoreDepartment = $('scoreDepartment'); if (scoreDepartment) scoreDepartment.addEventListener('change', function(){ fillSubjectsForClass(); loadScores(); });
    $('scoreClass').addEventListener('change', function(){ fillSubjectsForClass(); loadScores(); });
    $('scoreSubject').addEventListener('change', loadScores);
    $('scoreTerm').addEventListener('change', loadScores);
    $('saveScoresBtn').addEventListener('click', function(){ saveScores(false); });
    var submitBtn = $('submitScoresBtn'); if (submitBtn) submitBtn.addEventListener('click', function(){ saveScores(true); });
    var closePm = $('closeProfileModal'); if (closePm) closePm.addEventListener('click', function(){ $('profileModal').style.display='none'; });
    var pm = $('profileModal'); if (pm) pm.addEventListener('click', function(e){ if (e.target === pm) pm.style.display='none'; });
    restoreSession();
  });
})();
