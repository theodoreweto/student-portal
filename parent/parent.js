(function () {
  'use strict';
  var config = window.ATI_ADMISSIONS_SUPABASE_CONFIG || window.ATI_SUPABASE_CONFIG || window.ATI_SUPABASE || {};
  var client = config.url && config.publishableKey && window.supabase ? window.supabase.createClient(config.url, config.publishableKey) : null;
  var students = [];
  var mustChangePassword = false;

  function $(id) { return document.getElementById(id); }
  function escapeHtml(v) { return String(v || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }
  function setMsg(id, text, isError) { var el=$(id); if(!el) return; el.textContent=text||''; el.classList.toggle('error', !!isError); }
  function toast(msg) { var el=$('toast'); if(!el) return; el.textContent=msg; el.classList.add('show'); clearTimeout(el._t); el._t=setTimeout(function(){ el.classList.remove('show'); }, 2800); }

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

  async function invoke(action, payload) {
    var result = await client.functions.invoke('parents-admin', { body: Object.assign({ action: action }, payload || {}) });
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

  function showLogin() {
    $('loginPanel').hidden = false;
    $('dashboardPanel').hidden = true;
    $('logoutButton').hidden = true;
    $('changePasswordButton').hidden = true;
    $('userIdentity').hidden = true;
  }
  function showDashboard() {
    $('loginPanel').hidden = true;
    $('dashboardPanel').hidden = false;
    $('logoutButton').hidden = false;
    $('changePasswordButton').hidden = false;
  }

  function renderStudentChips() {
    var wrap = $('studentChips');
    if (!wrap) return;
    var selected = $('studentSelect').value;
    wrap.innerHTML = students.map(function (s) {
      var active = s.user_id === selected;
      return '<button type="button" class="student-chip' + (active ? ' active' : '') + '" data-student-user-id="' + escapeHtml(s.user_id) + '" aria-pressed="' + (active ? 'true' : 'false') + '">' +
        '<strong>' + escapeHtml(s.full_name || 'Student') + '</strong>' +
        '<small>' + escapeHtml([s.student_id, s.form].filter(Boolean).join(' · ') || 'Linked student') + '</small>' +
        '</button>';
    }).join('');
    wrap.querySelectorAll('[data-student-user-id]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        $('studentSelect').value = btn.getAttribute('data-student-user-id');
        renderStudentChips();
        loadResults();
      });
    });
  }

  async function loadDashboard() {
    setMsg('dashboardMessage', 'Loading…', false);
    try {
      var res = await invoke('dashboard', {});
      var parent = res.parent || {};
      mustChangePassword = !!res.must_change_password;
      students = res.students || [];
      var parentName = parent.full_name || parent.email || 'Parent / Guardian';
      $('userIdentity').textContent = parentName;
      $('userIdentity').hidden = false;
      if ($('greetingName')) {
        var hour = new Date().getHours();
        var salute = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
        $('greetingName').textContent = salute + ', ' + (parent.full_name || 'Parent / Guardian');
      }
      if ($('studentsCount')) $('studentsCount').textContent = String(students.length);
      if ($('semestersCount')) $('semestersCount').textContent = '—';
      var sel = $('studentSelect');
      sel.innerHTML = '<option value="">Select a student</option>' + students.map(function(s){
        var label = (s.full_name || 'Student') + (s.student_id ? ' ('+s.student_id+')' : '') + (s.form ? ' - '+s.form : '');
        return '<option value="'+escapeHtml(s.user_id)+'">'+escapeHtml(label)+'</option>';
      }).join('');
      renderStudentChips();
      $('studentSummary').innerHTML = students.length
        ? '<strong>' + students.length + ' linked student' + (students.length === 1 ? '' : 's') + '</strong><div class="muted" style="margin-top:4px;">Choose a student above to see their published results.</div>'
        : '<strong>No linked students yet</strong><div class="muted" style="margin-top:4px;">Contact the school administrator if a student is missing.</div>';
      setMsg('dashboardMessage', '', false);
      if (students.length === 1) { sel.value = students[0].user_id; renderStudentChips(); loadResults(); }
      if (mustChangePassword) openPasswordDialog(true);
    } catch (e) {
      console.error(e);
      setMsg('dashboardMessage', e.message || 'Could not load dashboard.', true);
    }
  }

  function renderStudentSummary(student) {
    if (!student) {
      $('studentSummary').innerHTML = '<span class="muted">Choose a student to see their details and published results.</span>';
      return;
    }
    $('studentSummary').innerHTML = '<strong>'+escapeHtml(student.full_name||'Student')+'</strong>' +
      '<div class="muted" style="margin-top:4px;">' + escapeHtml([student.student_id, student.form, student.programme, student.department].filter(Boolean).join(' • ') || 'No profile details') + '</div>' +
      (student.relationship ? '<div class="muted" style="margin-top:4px;">Relationship: '+escapeHtml(student.relationship)+'</div>' : '');
    renderStudentChips();
  }

  async function loadResults() {
    var studentId = $('studentSelect').value;
    var student = students.find(function(s){ return s.user_id === studentId; });
    renderStudentSummary(student);
    if ($('semestersCount')) $('semestersCount').textContent = '—';
    if (!studentId) { $('resultsContainer').innerHTML = '<span class="muted">Select a student to load published results.</span>'; return; }
    $('resultsContainer').innerHTML = '<span class="muted">Loading published results…</span>';
    try {
      var res = await invoke('get_student_results', { student_user_id: studentId });
      var semesters = res.semesters || [];
      if ($('semestersCount')) $('semestersCount').textContent = String(semesters.length);
      if (!semesters.length) { $('resultsContainer').innerHTML = '<p class="muted">No published results are available for this student yet. Results appear here once the school publishes them.</p>'; return; }
      $('resultsContainer').innerHTML = semesters.map(function(semester){
        var rows = semester.rows || [];
        var avg = rows.length ? (rows.reduce(function(sum,r){ return sum + (Number(r.score)||0); },0) / rows.length) : 0;
        return '<div class="semester-block">' +
          '<div class="semester-head"><div><h3>'+escapeHtml(semester.semester_name || 'Semester')+'</h3>' +
          '<div class="semester-meta">'+rows.length+' published subject' + (rows.length === 1 ? '' : 's') + ' • Average: '+avg.toFixed(1)+'</div></div>' +
          '<span class="status-chip published">Published</span></div>' +
          '<div class="table-wrap"><table><thead><tr><th>Subject</th><th>Class score (30)</th><th>Exam score (70)</th><th>Total (100)</th><th>Grade</th><th>Remark</th></tr></thead><tbody>' +
          rows.map(function(r){
            var examStatus = r.examination_status || 'Present';
            var present = examStatus === 'Present';
            return '<tr><td>'+escapeHtml(r.subject||'')+'</td><td>'+escapeHtml(r.assessment_score == null ? '—' : r.assessment_score)+'</td><td>'+escapeHtml(!present ? '—' : (r.examination_score == null ? '—' : r.examination_score))+'</td><td>'+escapeHtml(!present ? examStatus : (r.score==null?'—':String(r.score)))+'</td><td>'+(present ? (r.grade_code?'<span class="grade-pill">'+escapeHtml(r.grade_code)+'</span>':'—') : escapeHtml(examStatus))+'</td><td>'+escapeHtml(!present ? examStatus : (r.remark||'—'))+'</td></tr>';
          }).join('') + '</tbody></table></div></div>';
      }).join('');
    } catch (e) {
      console.error(e);
      $('resultsContainer').innerHTML = '<p class="message error">'+escapeHtml(e.message || 'Could not load results.')+'</p>';
    }
  }

  function openPasswordDialog(required) {
    var dlg = $('passwordDialog');
    if (!dlg || typeof dlg.showModal !== 'function') return;
    var form = $('passwordForm'); if (form) form.reset();
    setMsg('passwordMessage', '', false);
    initPasswordToggles(dlg);
    var cancel = $('cancelPasswordBtn');
    if (cancel) cancel.hidden = !!required;
    dlg.showModal();
  }

  async function changePassword(e) {
    e.preventDefault();
    setMsg('passwordMessage', '', false);
    var current = $('currentParentPassword').value;
    var next = $('newParentPassword').value;
    var confirm = $('confirmParentPassword').value;
    if (next.length < 8) { setMsg('passwordMessage', 'New password must be at least 8 characters.', true); return; }
    if (next !== confirm) { setMsg('passwordMessage', 'New passwords do not match.', true); return; }
    var btn = $('savePasswordBtn'); if (btn) btn.disabled = true;
    try {
      var userData = await client.auth.getUser();
      var email = (userData.data && userData.data.user && userData.data.user.email) || ($('loginEmail').value || '').trim();
      if (!email) throw new Error('Could not determine your login email. Please sign in again.');
      var check = await client.auth.signInWithPassword({ email: email, password: current });
      if (check.error) throw new Error('Current password is incorrect.');
      await invoke('change_password', { new_password: next });
      mustChangePassword = false;
      var dlg = $('passwordDialog'); if (dlg && dlg.open) dlg.close();
      $('passwordForm').reset();
      toast('Password updated.');
    } catch (err) {
      console.error(err);
      setMsg('passwordMessage', err.message || 'Could not change password.', true);
    } finally { if (btn) btn.disabled = false; }
  }

  async function restoreSession() {
    if (!client) { setMsg('loginError','Portal is not configured.', true); return; }
    var { data } = await client.auth.getSession();
    var session = data && data.session;
    if (!session) { showLogin(); return; }
    try {
      await invoke('dashboard', {});
      showDashboard();
      await loadDashboard();
    } catch (e) {
      console.warn(e);
      await client.auth.signOut();
      showLogin();
    }
  }

  async function signIn(e) {
    e.preventDefault();
    if (!client) { setMsg('loginError','Portal is not configured.', true); return; }
    var btn = $('loginButton'); btn.disabled = true; setMsg('loginError','',false);
    try {
      var email = $('loginEmail').value.trim();
      var password = $('loginPassword').value;
      var { error } = await client.auth.signInWithPassword({ email: email, password: password });
      if (error) throw error;
      // verify role
      await invoke('dashboard', {});
      showDashboard();
      await loadDashboard();
      $('loginForm').reset();
    } catch (err) {
      console.error(err);
      try { await client.auth.signOut(); } catch (_) {}
      setMsg('loginError', err.message || 'Could not sign in.', true);
      showLogin();
    } finally { btn.disabled = false; }
  }

  async function signOut() {
    try { await client.auth.signOut(); } catch (e) {}
    showLogin();
  }

  document.addEventListener('DOMContentLoaded', function () {
 
    initPasswordToggles(document);
    $('loginForm').addEventListener('submit', signIn);
    $('logoutButton').addEventListener('click', signOut);
    $('studentSelect').addEventListener('change', loadResults);
    var changeBtn = $('changePasswordButton'); if (changeBtn) changeBtn.addEventListener('click', function () { openPasswordDialog(false); });
    var cancelPwd = $('cancelPasswordBtn'); if (cancelPwd) cancelPwd.addEventListener('click', function () { var d = $('passwordDialog'); if (d && d.open) d.close(); });
    var pwdForm = $('passwordForm'); if (pwdForm) pwdForm.addEventListener('submit', changePassword);
    var pwdDlg = $('passwordDialog'); if (pwdDlg) pwdDlg.addEventListener('click', function (ev) { if (ev.target === pwdDlg && !mustChangePassword && pwdDlg.open) pwdDlg.close(); });
    restoreSession();
  });
})();


document.addEventListener('click', function(e){
  var btn = e.target && e.target.closest ? e.target.closest('[data-print-slip]') : null;
  if (!btn) return;
  var card = btn.closest('.card');
  if (!card) return window.print();
  var w = window.open('', '_blank');
  if (!w) return window.print();
  w.document.write('<html><head><title>ATI Result Slip</title><style>body{font-family:Arial,sans-serif;padding:20px;color:#1f1633;} table{width:100%;border-collapse:collapse;} th,td{border:1px solid #ccc;padding:8px;text-align:left;font-size:13px;} h2,h3,p{margin:0 0 8px;} .muted{color:#555;}</style></head><body>'+card.innerHTML+'</body></html>');
  w.document.close(); w.focus(); w.print();
});
