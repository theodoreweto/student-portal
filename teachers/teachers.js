(function () {
  'use strict';
  var config = window.ATI_ADMISSIONS_SUPABASE_CONFIG || window.ATI_SUPABASE_CONFIG || window.ATI_SUPABASE || {};
  var client = config.url && config.publishableKey && window.supabase ? window.supabase.createClient(config.url, config.publishableKey) : null;
  var classes = [];
  var students = [];

  function $(id) { return document.getElementById(id); }
  function setMsg(id, text, isError) {
    var el = $(id); if (!el) return;
    el.textContent = text || '';
    el.classList.toggle('error', !!isError);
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

  function setView(view) {
    document.querySelectorAll('[data-view]').forEach(function (v) { v.hidden = v.getAttribute('data-view') !== view; });
    document.querySelectorAll('[data-nav]').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-nav') === view); });
    var titles = {
      overview: ['Overview', 'Your classes, students, and tasks at a glance.'],
      classes: ['My classes', 'Classes and subjects assigned to you.'],
      scores: ['Enter scores', 'Record assessment scores for your students.'],
      students: ['Students', 'View students in your assigned classes.'],
      profile: ['My profile', 'Your teacher account details.']
    };
    var t = titles[view] || titles.overview;
    $('viewTitle').textContent = t[0]; $('viewDesc').textContent = t[1];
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
    if (!list.length) { tbody.innerHTML = '<tr><td colspan="4" class="muted">No students to show.</td></tr>'; return; }
    tbody.innerHTML = list.map(function (s) {
      return '<tr><td>' + escapeHtml(s.full_name) + '</td><td>' + escapeHtml(s.student_id) + '</td><td>' + escapeHtml(s.class_name || '') + '</td><td>' + escapeHtml(s.programme || '') + '</td></tr>';
    }).join('');
  }

  function fillScoreSelectors() {
    var cls = $('scoreClass'); var sub = $('scoreSubject'); var term = $('scoreTerm');
    if (cls) {
      var seen = {}; cls.innerHTML = '<option value="">Select class</option>';
      classes.forEach(function (c) { if (c.class_name && !seen[c.class_name]) { seen[c.class_name]=true; cls.innerHTML += '<option value="'+escapeHtml(c.class_name)+'">'+escapeHtml(c.class_name)+'</option>'; } });
    }
    if (term) {
      var seenT = {}; term.innerHTML = '<option value="">Select term</option>';
      classes.forEach(function (c) { var t=c.term||''; if (t && !seenT[t]) { seenT[t]=true; term.innerHTML += '<option value="'+escapeHtml(t)+'">'+escapeHtml(t)+'</option>'; } });
      if (term.options.length === 1) term.innerHTML += '<option value="" disabled>No term set on assignments</option>';
    }
    var cf = $('studentClassFilter');
    if (cf) {
      var seenC = {}; cf.innerHTML = '<option value="all">All classes</option>';
      classes.forEach(function(c){ if (c.class_name && !seenC[c.class_name]) { seenC[c.class_name]=true; cf.innerHTML += '<option value="'+escapeHtml(c.class_name)+'">'+escapeHtml(c.class_name)+'</option>'; } });
    }
  }

  function fillSubjectsForClass() {
    var cls = $('scoreClass'); var sub = $('scoreSubject'); if(!cls||!sub) return;
    var val = cls.value; sub.innerHTML = '<option value="">Select subject</option>';
    classes.filter(function(c){ return c.class_name === val; }).forEach(function(c){
      sub.innerHTML += '<option value="'+escapeHtml(c.subject)+'">'+escapeHtml(c.subject)+'</option>';
    });
  }

  async function loadScores() {
    var cls = $('scoreClass').value; var sub = $('scoreSubject').value; var term = $('scoreTerm').value;
    if (!cls || !sub || !term) { $('scoresRows').innerHTML = '<tr><td colspan="5" class="muted">Select a class, subject, and term.</td></tr>'; $('saveScoresBtn').disabled = true; return; }
    setMsg('scoresMessage', 'Loading students…', false);
    try {
      var res = await invoke('list_scores', { class_name: cls, subject: sub, term_name: term });
      var rows = res.rows || [];
      $('saveScoresBtn').disabled = rows.length === 0;
      if (!rows.length) { $('scoresRows').innerHTML = '<tr><td colspan="5" class="muted">No students found for this class.</td></tr>'; setMsg('scoresMessage','',false); return; }
      $('scoresRows').innerHTML = rows.map(function (r) {
        return '<tr data-user-id="'+escapeHtml(r.user_id)+'" data-term-id="'+escapeHtml(r.term_id||'')+'">' +
          '<td>'+escapeHtml(r.full_name)+'</td><td>'+escapeHtml(r.student_id)+'</td>' +
          '<td><input type="number" min="0" max="30" step="0.5" class="score-in ca" value="'+(r.assessment_score==null?'':escapeHtml(String(r.assessment_score)))+'" style="width:90px"></td>' +
          '<td><input type="number" min="0" max="70" step="0.5" class="score-in ex" value="'+(r.examination_score==null?'':escapeHtml(String(r.examination_score)))+'" style="width:90px"></td>' +
          '<td class="total-cell">'+(r.score==null?'—':escapeHtml(String(r.score)))+'</td></tr>';
      }).join('');
      $('scoresRows').querySelectorAll('input').forEach(function(inp){ inp.addEventListener('input', recalcTotals); });
      recalcTotals();
      setMsg('scoresMessage', rows.length + ' student(s) loaded.', false);
    } catch (e) { console.error(e); setMsg('scoresMessage', e.message || 'Could not load scores.', true); }
  }

  function recalcTotals() {
    $('scoresRows').querySelectorAll('tr[data-user-id]').forEach(function (tr) {
      var ca = tr.querySelector('.ca').value; var ex = tr.querySelector('.ex').value;
      var caN = ca === '' ? null : Number(ca); var exN = ex === '' ? null : Number(ex);
      var total = (caN!=null && !isNaN(caN) && exN!=null && !isNaN(exN)) ? (caN+exN) : null;
      tr.querySelector('.total-cell').textContent = to
tal == null ? '—' : String(total);
    });
  }

  async function saveScores() {
    var sub = $('scoreSubject').value; var term = $('scoreTerm').value; var cls = $('scoreClass').value;
    if (!sub || !term || !cls) return;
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
    if (!payload.length) return;
    var btn = $('saveScoresBtn'); btn.disabled = true;
    setMsg('scoresMessage', 'Saving scores…', false);
    try {
      await invoke('save_scores', { rows: payload });
      toast('Scores saved.');
      setMsg('scoresMessage', 'Scores saved.', false);
      await loadScores();
    } catch (e) { console.error(e); setMsg('scoresMessage', e.message || 'Could not save scores.', true); }
    finally { btn.disabled = false; }
  }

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
    $('loginForm').addEventListener('submit', login);
    $('logoutButton').addEventListener('click', logout);
    $('sidebarToggle').addEventListener('click', function(){ $('sidebar').classList.contains('is-open') ? closeSidebar() : openSidebar(); });
    $('sidebarBackdrop').addEventListener('click', closeSidebar);
    document.querySelectorAll('[data-nav]').forEach(function (b) { b.addEventListener('click', function(){ setView(b.getAttribute('data-nav')); }); });
    document.querySelectorAll('[data-go]').forEach(function (b) { b.addEventListener('click', function(){ setView(b.getAttribute('data-go')); }); });
    $('refreshClassesBtn').addEventListener('click', loadDashboard);
    $('studentSearch').addEventListener('input', renderStudents);
    $('studentClassFilter').addEventListener('change', renderStudents);
    $('scoreClass').addEventListener('change', function(){ fillSubjectsForClass(); loadScores(); });
    $('scoreSubject').addEventListener('change', loadScores);
    $('scoreTerm').addEventListener('change', loadScores);
    $('saveScoresBtn').addEventListener('click', saveScores);
    restoreSession();
  });
})();
