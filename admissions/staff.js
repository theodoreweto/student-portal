(function () {
  'use strict';

  var config = window.ATI_ADMISSIONS_SUPABASE_CONFIG || {};
  var sdk = window.supabase;
  var client = sdk && config.url && config.publishableKey
    ? sdk.createClient(config.url, config.publishableKey, {
      auth: {
        storage: window.sessionStorage,
        autoRefreshToken: true,
        persistSession: true
      }
    })
    : null;
  var applications = [];
  var activeApplication = null;
  var toastTimer = null;
  var currentStaff = null;
  var currentStaffEmail = '';

  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (character) {
      return {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
      }[character];
    });
  }

  function displayDate(value) {
    if (!value) return '—';
    var date = new Date(value);
    return isNaN(date.getTime())
      ? '—'
      : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function formatBytes(value) {
    var bytes = Number(value);
    if (!isFinite(bytes) || bytes <= 0) return '0 KB';
    if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  }

  function showToast(message) {
    var toast = $('toast');
    toast.textContent = message;
    toast.classList.add('show');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () { toast.classList.remove('show'); }, 3200);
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
  function setMessage(id, message, isError) {
    var element = $(id);
    element.textContent = message || '';
    element.classList.toggle('error', Boolean(isError));
  }

  function showDashboard(staff) {
    currentStaff = staff || null;
    $('loginPanel').hidden = true;
    $('dashboardPanel').hidden = false;
    $('staffIdentity').textContent = staff && staff.role === 'principal' ? 'Principal' : 'Administrator';
    $('staffIdentity').hidden = false;
    var lo = $('logoutButton');
    if (lo) lo.hidden = false;
    var se = $('sidebarStaffEmail');
    if (se && client && client.auth && client.auth.getSession) {
      client.auth.getSession().then(function (r) {
        if (r && r.data && r.data.session && r.data.session.user) {
          currentStaffEmail = r.data.session.user.email || '';
          se.textContent = currentStaffEmail;
        } else { currentStaffEmail = ''; se.textContent = ''; }
      }).catch(function () { se.textContent = ''; });
    }
    var toggle = $('sidebarToggle');
    if (toggle) toggle.hidden = false;
    setAdminView('dashboard');
  }

  function showLogin() {
    $('loginPanel').hidden = false;
    $('dashboardPanel').hidden = true;
    $('staffIdentity').hidden = true;
    var lo = $('logoutButton');
    if (lo) lo.hidden = true;
    var se = $('sidebarStaffEmail');
    if (se) se.textContent = '';
    var toggle = $('sidebarToggle');
    if (toggle) toggle.hidden = true;
    closeMobileSidebar();
  }

  async function checkStaffAccess(user) {
    var result = await client.from('admissions_staff')
      .select('role, is_active')
      .eq('user_id', user.id)
      .maybeSingle();
    if (result.error) throw result.error;
    if (!result.data || !result.data.is_active) {
      throw new Error('This account is not authorized for the admissions dashboard.');
    }
    return result.data;
  }

  var staffProfile = { role: '', user_id: '' };

  function closeStaffProfile() {
    var modal = $('staffProfileModal');
    if (modal) { modal.hidden = true; modal.style.display = 'none'; }
  }

  function staffDetail(label, value) {
    return '<div class="detail-item"><small>' + escapeHtml(label) + '</small><div>' + escapeHtml(value || '—') + '</div></div>';
  }

  async function openStaffProfile(value) {
    var parts = String(value || '').split('|');
    if (parts.length !== 2 || !['hod', 'teacher'].includes(parts[0])) return;
    staffProfile = { role: parts[0], user_id: parts[1] };
    var modal = $('staffProfileModal');
    var body = $('staffProfileBody');
    var title = $('staffProfileTitle');
    if (!modal || !body) return;
    if (title) title.textContent = parts[0] === 'hod' ? 'HOD profile' : 'Teacher profile';
    modal.hidden = false;
    modal.style.display = 'flex';
    body.innerHTML = 'Loading profile…';
    try {
      var res = await invokeStaffAction('get_staff_profile', { role: staffProfile.role, user_id: staffProfile.user_id });
      var p = res.profile || {};
      var photo = window.ATI_PROFILE_PHOTO;
      var items = [
        ['Full name', p.full_name], ['Email', p.email], ['Phone', p.phone],
        ['Department / programme', p.department], ['Role', parts[0] === 'hod' ? 'Head of Department' : 'Teacher'],
        ['Account status', p.deleted_at ? 'Deleted' : (p.is_active === false ? 'Inactive' : 'Active')],
        ['Member since', photo ? photo.fmtDate(p.created_at) : displayDate(p.created_at)],
      ];
      if (parts[0] === 'teacher') {
        items.push(['Approval status', p.approval_status || p.status || 'Approved']);
        items.push(['Approved on', photo ? photo.fmtDate(p.approved_at) : displayDate(p.approved_at)]);
      }
      var extra = '';
      if (parts[0] === 'hod' && res.summary) {
        extra = '<h3 style="margin:18px 0 8px;font-size:1rem;">Department overview</h3><div class="detail-grid">' +
          staffDetail('Department classes', res.summary.department_classes) +
          staffDetail('Students', res.summary.students) +
          staffDetail('Teachers', res.summary.teachers) +
          staffDetail('Active assignments', res.summary.assignments) + '</div>';
      }
      if (parts[0] === 'teacher') {
        extra = '<h3 style="margin:18px 0 8px;font-size:1rem;">Active class &amp; subject assignments</h3><div class="table-wrap"><table><thead><tr><th>Class</th><th>Subject</th><th>Semester</th><th>Academic year</th></tr></thead><tbody>' +
          ((res.assignments || []).length
            ? res.assignments.map(function (a) {
                return '<tr><td>' + escapeHtml(a.class_name) + '</td><td>' + escapeHtml(a.subject) + '</td><td>' + escapeHtml(a.semester_name || '—') + '</td><td>' + escapeHtml(a.academic_year || '—') + '</td></tr>';
              }).join('')
            : '<tr><td colspan="4" class="muted">No active assignments.</td></tr>') + '</tbody></table></div>';
      }
      body.innerHTML =
        '<div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap;margin-bottom:16px;">' +
          (photo ? photo.html(p.avatar_url, p.full_name, 88) : '') +
          '<div><h3 style="margin:0 0 4px;">' + escapeHtml(p.full_name || (parts[0] === 'hod' ? 'HOD' : 'Teacher')) + '</h3>' +
          '<div class="muted">' + escapeHtml(p.department || 'Department not set') + '</div>' +
          '<div style="margin-top:6px;"><span class="badge approved">Read-only view</span></div></div></div>' +
        '<div class="detail-grid">' + items.map(function (pair) { return staffDetail(pair[0], pair[1]); }).join('') + '</div>' + extra +
        '<p class="muted" style="margin-top:14px;font-size:12px;">Staff IDs are intentionally hidden in this view. No edits can be made here.</p>';
    } catch (e) {
      body.innerHTML = '<p class="message error">' + escapeHtml(e.message || 'Could not load profile.') + '</p>';
    }
  }

  function wireResultBatchUi() {
    var refreshResultBatchesBtn = $('refreshResultBatchesBtn'); if (refreshResultBatchesBtn) refreshResultBatchesBtn.addEventListener('click', loadResultBatches);
    var saveResultSettingsBtn = $('saveResultSettingsBtn'); if (saveResultSettingsBtn) saveResultSettingsBtn.addEventListener('click', saveResultSettings);
    document.addEventListener('click', function(e){
      var b = e.target && e.target.closest ? e.target.closest('[data-admin-batch]') : null;
      if (b) { e.preventDefault(); adminReviewBatch(b.getAttribute('data-batch-id'), b.getAttribute('data-admin-batch')); }
    });
  }

  async function restoreSession() {
    if (!client) {
      setMessage('loginError', 'Admissions portal configuration is missing.', true);
      return;
    }
    var result = await client.auth.getSession();
    if (result.error) {
      setMessage('loginError', 'Could not restore the staff session. Please sign in again.', true);
      return;
    }
    if (!result.data.session) return;
    try {
      var staff = await checkStaffAccess(result.data.session.user);
      showDashboard(staff);
    } catch (error) {
      console.error('Could not verify admissions staff session', error);
      await client.auth.signOut();
      setMessage('loginError', error.message || 'This account is not authorized.', true);
    }
  }

  async function signIn(event) {
    event.preventDefault();
    if (!client) {
      setMessage('loginError', 'Admissions portal configuration is missing.', true);
      return;
    }
    var button = $('loginButton');
    button.disabled = true;
    setMessage('loginError', '', false);
    try {
      var result = await client.auth.signInWithPassword({
        email: $('staffEmail').value.trim(),
        password: $('staffPassword').value
      });
      if (result.error) throw result.error;
      var staff = await checkStaffAccess(result.data.user);
      $('staffPassword').value = '';
      showDashboard(staff);
    } catch (error) {
      console.error('Admissions staff sign-in failed', error);
      if (client) await client.auth.signOut();
      setMessage('loginError', error.message === 'Invalid login credentials'
        ? 'The email or password is incorrect.'
        : error.message || 'Sign-in could not be completed.', true);
    } finally {
      button.disabled = false;
    }
  }

  async function signOut() {
    if (!client) return;
    var result = await client.auth.signOut();
    if (result.error) {
      console.error('Admissions staff sign-out failed', result.error);
      showToast('Could not securely end the session. Please try again.');
      return;
    }
    showLogin();
    applications = [];
  }

  function updateApplicationsOverview(list) {
    var src = Array.isArray(list) ? list : applications;
    var counts = { total: src.length, submitted: 0, under_review: 0, accepted: 0, rejected: 0, enrolled: 0 };
    src.forEach(function (a) {
      if (counts[a.status] !== undefined) counts[a.status] += 1;
    });
    if ($('ovTotal')) $('ovTotal').textContent = String(counts.total);
    if ($('ovSubmitted')) $('ovSubmitted').textContent = String(counts.submitted);
    if ($('ovUnderReview')) $('ovUnderReview').textContent = String(counts.under_review);
    if ($('ovAccepted')) $('ovAccepted').textContent = String(counts.accepted);
    if ($('ovEnrolled')) $('ovEnrolled').textContent = String(counts.enrolled);
    if ($('ovRejected')) $('ovRejected').textContent = String(counts.rejected);
  }
  function populateProgrammeFilter() {
    var sel = $('programmeFilter');
    if (!sel) return;
    var current = sel.value || 'all';
    var seen = {};
    var opts = ['<option value="all">All programmes</option>'];
    applications.forEach(function (a) {
      var p = String(a.programme_choice || '').trim();
      if (p && !seen[p]) { seen[p] = true; opts.push('<option value="' + escapeHtml(p) + '">' + escapeHtml(p) + '</option>'); }
    });
    sel.innerHTML = opts.join('');
    sel.value = seen[current] || current === 'all' ? current : 'all';
  }
  function filteredApplications() {
    var query = ($('searchInput').value || '').trim().toLowerCase();
    var status = $('statusFilter').value || 'all';
    var programme = $('programmeFilter') ? $('programmeFilter').value : 'all';
    return applications.filter(function (application) {
      var statusMatches = status === 'all' || application.status === status;
      var progMatches = programme === 'all' || String(application.programme_choice || '').trim() === programme;
      var queryMatches = !query || [
        application.applicant_name,
        application.programme_choice,
        application.id
      ].some(function (value) {
        return String(value || '').toLowerCase().indexOf(query) !== -1;
      });
      return statusMatches && progMatches && queryMatches;
    });
  }

  function renderApplications() {
    var rows = $('applicationRows');
    var filtered = filteredApplications();
    if (!filtered.length) {
      rows.innerHTML = '<tr><td colspan="5">No applications match this view. <button type="button" class="button button-outline" id="clearFiltersInlineBtn" style="margin-left:8px;">Clear filters</button></td></tr>';
      var clr = $('clearFiltersInlineBtn');
      if (clr) clr.addEventListener('click', clearApplicationFilters);
      updateApplicationsOverview(applications);
      return;
    }
    rows.innerHTML = filtered.map(function (application) {
      return '<tr>' +
        '<td title="' + escapeHtml(application.applicant_name || '') + '">' + escapeHtml(application.applicant_name) + '</td>' +
        '<td title="' + escapeHtml(application.programme_choice || '') + '">' + escapeHtml(application.programme_choice) + '</td>' +
        '<td>' + escapeHtml(displayDate(application.submitted_at)) + '</td>' +
        '<td><span class="status status-' + escapeHtml(application.status) + '">' +
          escapeHtml((application.status || '').replace('_', ' ')) + '</span></td>' +
        '<td><div style="display:flex;gap:6px;flex-wrap:wrap;">' +
          '<button class="row-action" type="button" data-open-application="' + escapeHtml(application.id) + '">Review</button>' +
          '<button class="btn-danger" type="button" data-delete-application="' + escapeHtml(application.id) + '" data-app-name="' + escapeHtml(application.applicant_name || '') + '">Delete</button>' +
        '</div></td>' +
        '</tr>';
    }).join('');
    rows.querySelectorAll('[data-open-application]').forEach(function (button) {
      button.addEventListener('click', function () {
        openApplication(button.getAttribute('data-open-application'));
      });
    });
    rows.querySelectorAll('[data-delete-application]').forEach(function (button) {
      button.addEventListener('click', function () {
        deleteApplicationFromList(button.getAttribute('data-delete-application'), button.getAttribute('data-app-name') || 'this application', button);
      });
    });
    updateApplicationsOverview(applications);
  }
  function clearApplicationFilters() {
    var si = $('searchInput'); if (si) si.value = '';
    var sf = $('statusFilter'); if (sf) sf.value = 'all';
    var pf = $('programmeFilter'); if (pf) pf.value = 'all';
    renderApplications();
  }

  async function loadApplications() {
    setMessage('dashboardMessage', 'Loading applications…', false);
    var result = await client.from('admission_applications')
      .select('id, applicant_name, date_of_birth, gender, applicant_phone, applicant_email, home_address, guardian_name, guardian_phone, guardian_email, previous_school, programme_choice, academic_results, source, status, admission_year, student_id, student_user_id, enrolled_at, submitted_at, decision_notes, house')
      .order('submitted_at', { ascending: false })
      .limit(250);
    if (result.error) {
      console.error('Could not load admissions applications', result.error);
      applications = [];
      setMessage('dashboardMessage', 'Applications could not be loaded. Check the admissions migration and staff access.', true);
      renderApplications();
      return;
    }
    applications = result.data || [];
    setMessage('dashboardMessage', applications.length
      ? applications.length + ' application' + (applications.length === 1 ? '' : 's')
      : 'No applications have been recorded yet.', false);
    renderApplications();
  }



  function detailItem(label, value) {
    return '<div class="detail-item"><small>' + escapeHtml(label) +
      '</small><div>' + escapeHtml(value || '—') + '</div></div>';
  }

  async function openApplication(id) {
    var application = applications.find(function (item) { return item.id === id; });
    if (!application) return;
    activeApplication = application;

    var responses = await Promise.all([
      client.from('admission_status_events')
        .select('previous_status, new_status, note, created_at')
        .eq('application_id', id)
        .order('created_at', { ascending: false }),
      client.from('admission_application_documents')
        .select('id, original_filename, content_type, size_bytes, uploaded_at')
        .eq('application_id', id)
        .order('uploaded_at', { ascending: true })
    ]);
    var historyResult = responses[0];
    var documentsResult = responses[1];
    if (historyResult.error) {
      console.error('Could not load application history', historyResult.error);
      showToast('Application history could not be loaded.');
      return;
    }
    if (documentsResult.error) {
      console.error('Could not load application documents', documentsResult.error);
    }
    var documents = documentsResult.error ? [] : (documentsResult.data || []);
    var results = application.academic_results && application.academic_results.notes
      ? application.academic_results.notes
      : JSON.stringify(application.academic_results || {});
    var canEdit = application.status === 'submitted' || application.status === 'under_review' || application.status === 'enrolled';
    $('applicationDetails').innerHTML =
      '<div class="eyebrow">Application review</div>' +
      '<h2>' + escapeHtml(application.applicant_name) + '</h2>' +
      '<p class="muted">Reference: ' + escapeHtml(application.id) + '</p>' +
      (canEdit ? '<button type="button" class="button button-outline" id="editApplicationDetailsBtn" style="margin-bottom:12px;">Edit details</button>' : '') +
      (application.student_user_id ? '<button type="button" class="button button-outline" id="viewStudentProfileBtn" style="margin-bottom:12px;margin-left:8px;">View student profile</button>' : '') +
      (application.student_user_id ? '<button type="button" class="button button-outline" id="issueStudentCredentialsBtn" style="margin-bottom:12px;margin-left:8px;">Student access notice</button>' : '') +
      (application.student_user_id ? '<button type="button" class="button button-outline" id="issueParentCredentialsBtn" style="margin-bottom:12px;margin-left:8px;">Parent access notice</button>' : '') +
      '<div class="detail-grid">' +
        detailItem('Date of birth', displayDate(application.date_of_birth)) +
        detailItem('Gender', application.gender) +
        detailItem('Applicant phone', application.applicant_phone) +
        detailItem('Applicant email', application.applicant_email) +
        detailItem('Home town / address', application.home_address) +
        detailItem('Parent / guardian', application.guardian_name) +
        detailItem('Guardian phone', application.guardian_phone) +
        detailItem('Guardian email', application.guardian_email) +
        detailItem('Previous school', application.previous_school) +
        detailItem('House', application.house || 'Not assigned') +
        detailItem('Programme applied for', application.programme_choice) +
        detailItem('Academic results', results) +
        detailItem('Application source', application.source === 'public' ? 'Online applicant' : 'Recorded by staff') +
        detailItem('Current status', application.status.replace('_', ' ')) +
        detailItem('Admission year', application.admission_year) +
        detailItem('Student ID', application.student_id) +
      '</div>' +
      (application.status === 'accepted' && !application.student_user_id
        ? '<div class="id-assignment"><p class="muted" style="margin:0;">Student accounts are now created by the HOD and approved in <strong>Staff management</strong>.</p></div>'
        : '') +
      (application.student_user_id || application.status === 'enrolled'
        ? '<div class="danger-zone"><h3 class="danger-zone-title">Remove enrolled student</h3><p class="muted">Permanently remove this student\'s portal account and related data. This cannot be undone.</p>' + (application.student_user_id ? '<button type="button" class="btn-danger" id="removeStudentFromAppBtn">Remove student</button>' : '<p class="muted" style="margin:0;color:#b91c1c;">No linked student account found for this record, so removal is not available here.</p>') + '</div>'
        : '') +
      (!application.student_user_id && application.status !== 'submitted'
        ? '<div class="danger-zone"><h3 class="danger-zone-title">Delete admission record</h3><p class="muted">Permanently delete this admission application and its uploaded documents/history from records. Use this to clean up leftover records after a student was removed.</p><button type="button" class="btn-danger" id="deleteAdmissionRecordBtn">Delete admission record</button></div>'
        : '') +
      '<h3>Supporting documents</h3>' +
      '<div class="document-list">' +
        (documents.length
          ? documents.map(function (document) {
            return '<div class="document-row">' +
              '<div><strong>' + escapeHtml(document.original_filename) + '</strong>' +
              '<small>' + escapeHtml(displayDate(document.uploaded_at)) + ' · ' +
                escapeHtml(formatBytes(document.size_bytes)) + '</small></div>' +
              '<button class="button button-outline" type="button" data-open-document="' +
                escapeHtml(document.id) + '">Open</button></div>';
          }).join('')
          : '<p class="muted">No documents were uploaded with this application.</p>') +
      '</div>' +
      '<label class="review-note">Decision / review note<textarea id="decisionNote" rows="3" maxlength="2000">' +
        escapeHtml(application.decision_notes || '') + '</textarea></label>' +
      '<div class="review-actions">' +
        statusButton(application, 'under_review', 'Mark under review') +
        statusButton(application, 'accepted', 'Accept') +
        statusButton(application, 'rejected', 'Reject') +
      '</div>' +
      '<h3>Decision history</h3>' +
      '<div id="historyList">' + renderHistory(historyResult.data || []) + '</div>';
    $('applicationDialog').showModal();
    $('applicationDetails').querySelectorAll('[data-set-status]').forEach(function (button) {
      button.addEventListener('click', function () {
        updateStatus(button.getAttribute('data-set-status'));
      });
    });
    $('applicationDetails').querySelectorAll('[data-open-document]').forEach(function (button) {
      button.addEventListener('click', function () {
        openDocument(button.getAttribute('data-open-document'));
      });
    });
    var editBtn = $('editApplicationDetailsBtn');
    if (editBtn) editBtn.addEventListener('click', function () { openEditApplicationForm(application); });
    var viewProfileBtn = $('viewStudentProfileBtn');
    if (viewProfileBtn) viewProfileBtn.addEventListener('click', function () { viewStudentProfile(application); });
    var studentAccessBtn = $('issueStudentCredentialsBtn');
    if (studentAccessBtn) studentAccessBtn.addEventListener('click', function () { issueStudentCredentials(application, false); });
    var parentAccessBtn = $('issueParentCredentialsBtn');
    if (parentAccessBtn) parentAccessBtn.addEventListener('click', function () { issueParentCredentials(application); });
    var removeStudentBtn = $('removeStudentFromAppBtn');
    if (removeStudentBtn) {
      removeStudentBtn.addEventListener('click', function () {
        openRemoveStudentConfirm(application);
      });
    }
    var deleteRecordBtn = $('deleteAdmissionRecordBtn');
    if (deleteRecordBtn) {
      deleteRecordBtn.addEventListener('click', function () {
        deleteAdmissionRecord(application);
      });
    }
  }

  var appModalRoot = null;
  function ensureModalRoot() {
    if (appModalRoot) return appModalRoot;
    var root = document.createElement('div');
    root.className = 'modal-root';
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = '<div class="modal" role="dialog" aria-modal="true"></div>';
    root.addEventListener('click', function (ev) { if (ev.target === root) closeModal(); });
    document.body.appendChild(root);
    appModalRoot = root;
    return root;
  }
  function handleModalEscape(ev) { if (ev.key === 'Escape') closeModal(); }
  function openModal(html) {
    var root = ensureModalRoot();
    var box = root.querySelector('.modal');
    if (!box) return;
    box.innerHTML = html;
    root.classList.add('show');
    root.setAttribute('aria-hidden', 'false');
    var closeBtn = box.querySelector('.modal-close');
    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    document.addEventListener('keydown', handleModalEscape);
  }
  function closeModal() {
    if (!appModalRoot) return;
    appModalRoot.classList.remove('show');
    appModalRoot.setAttribute('aria-hidden', 'true');
    var box = appModalRoot.querySelector('.modal');
    if (box) box.innerHTML = '';
    document.removeEventListener('keydown', handleModalEscape);
  }

  var pendingAdminReason = null;
  function openAdminReasonDialog(options) {
    var dlg = $('adminReasonDialog');
    if (!dlg || typeof dlg.showModal !== 'function') return;
    pendingAdminReason = options || {};
    if ($('adminReasonTitle')) $('adminReasonTitle').textContent = options.title || 'Provide a reason';
    if ($('adminReasonDesc')) $('adminReasonDesc').textContent = options.desc || 'This reason is recorded and sent to the requester.';
    if ($('confirmAdminReasonBtn')) $('confirmAdminReasonBtn').textContent = options.confirmLabel || 'Submit';
    if ($('adminReasonText')) $('adminReasonText').value = '';
    if ($('adminReasonError')) $('adminReasonError').textContent = '';
    dlg.showModal();
    if ($('adminReasonText')) $('adminReasonText').focus();
  }
  function closeAdminReasonDialog() {
    var dlg = $('adminReasonDialog');
    if (dlg && dlg.open) dlg.close();
    pendingAdminReason = null;
  }
  async function confirmAdminReason() {
    if (!pendingAdminReason) return;
    var reason = (($('adminReasonText') || {}).value || '').trim();
    var err = $('adminReasonError');
    if (!reason) { if (err) err.textContent = 'A reason is required.'; return; }
    var btn = $('confirmAdminReasonBtn'); if (btn) btn.disabled = true;
    try {
      var cb = pendingAdminReason.onConfirm;
      closeAdminReasonDialog();
      if (cb) await cb(reason);
    } finally { if (btn) btn.disabled = false; }
  }

  async function viewStudentProfile(app) {
    if (!app || !app.student_user_id) return;
    try {
      var res = await invokeStaffAction('get_student_profile', { user_id: app.student_user_id });
      var sp = res && res.profile;
      if (!sp) { showToast('Student profile not found.'); return; }
      var avatarHtml = sp.avatar_url
        ? '<img src="' + escapeHtml(sp.avatar_url) + '" alt="Profile photo" style="width:96px;height:96px;border-radius:50%;object-fit:cover;border:2px solid #e5e7eb;">'
        : '<div style="width:96px;height:96px;border-radius:50%;background:#eef0f6;display:flex;align-items:center;justify-content:center;font-weight:700;color:#5b4e9c;font-size:28px;">' + escapeHtml((sp.initials || (sp.full_name || 'S').charAt(0)).toUpperCase()) + '</div>';
      var html = '<div class="modal-head"><div><div class="eyebrow">Student profile</div><h2>' + escapeHtml(sp.full_name || 'Student') + '</h2><p class="muted">' + escapeHtml(sp.student_id || '') + '</p></div><button class="modal-close" type="button" aria-label="Close">Close</button></div>' +
        '<div style="margin-top:12px;">' +
        '<div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap;margin-bottom:16px;">' + avatarHtml + '<div><p class="muted" style="margin:0;">Photo from student portal (if set)</p></div></div>' +
        '<div class="detail-grid">' +
          detailItem('Full name', sp.full_name) +
          detailItem('Student ID', sp.student_id) +
          detailItem('Programme', sp.programme) +
          detailItem('Level', sp.current_level) +
          detailItem('Form', sp.form) +
          detailItem('House', sp.house || 'Not assigned') +
          detailItem('Gender', sp.gender) +
          detailItem('Date of birth', displayDate(sp.date_of_birth)) +
          detailItem('Home town / address', sp.hometown) +
          detailItem('Student phone', sp.student_phone) +
          detailItem('Guardian name', sp.guardian_name) +
          detailItem('Guardian phone', sp.guardian_phone) +
          detailItem('Contact email', sp.contact_email) +
          detailItem('Admission date', displayDate(sp.admission_date)) +
        '</div>' +
        '</div>';
      openModal(html);
    } catch (e) {
      console.error(e);
      showToast(e.message || 'Could not load student profile.');
    }
  }

  async function openDocument(documentId) {
    try {
      var result = await invokeStaffAction('get_document_url', { document_id: documentId });
      if (result && result.url) {
        window.open(result.url, '_blank', 'noopener');
      } else {
        showToast('The document link could not be created.');
      }
    } catch (error) {
      console.error('Could not open application document', error);
      showToast(error.message || 'The document could not be opened.');
    }
  }

  function statusButton(application, status, label) {
    var allowedTransitions = {
      submitted: ['under_review', 'rejected'],
      under_review: ['accepted', 'rejected'],
      accepted: ['under_review'],
      rejected: ['under_review'],
      enrolled: []
    };
    if (!(allowedTransitions[application.status] || []).includes(status)) return '';
    return '<button class="button ' + (status === 'rejected' ? 'button-outline' : 'button-primary') +
      '" type="button" data-set-status="' + status + '">' + label + '</button>';
  }

  function renderHistory(events) {
    if (!events.length) return '<p class="muted">No review history recorded.</p>';
    return events.map(function (event) {
      var transition = event.previous_status
        ? event.previous_status.replace('_', ' ') + ' → ' + event.new_status.replace('_', ' ')
        : event.new_status.replace('_', ' ');
      return '<div class="detail-item"><small>' + escapeHtml(displayDate(event.created_at)) +
        '</small><div><strong>' + escapeHtml(transition) + '</strong>' +
        (event.note ? '<br>' + escapeHtml(event.note) : '') + '</div></div>';
    }).join('');
  }

  async function invokeStaffAction(action, payload) {
    var result = await client.functions.invoke('admissions-admin', {
      body: Object.assign({ action: action }, payload)
    });
    if (result.error) {
      var detail = result.data && result.data.error;
      if (!detail && result.error.context && typeof result.error.context.json === 'function') {
        try {
          var errorBody = await result.error.context.json();
          detail = errorBody && errorBody.error;
        } catch (parseError) {
          detail = '';
        }
      }
      throw new Error(detail || result.error.message || 'The admissions action failed.');
    }
    if (result.data && result.data.error) throw new Error(result.data.error);
    return result.data;
  }

  async function updateStatus(status) {
    if (!activeApplication) return;
    var buttons = $('applicationDetails').querySelectorAll('[data-set-status]');
    buttons.forEach(function (button) { button.disabled = true; });
    try {
      await invokeStaffAction('set_status', {
        application_id: activeApplication.id,
        status: status,
        note: $('decisionNote').value.trim()
      });
      $('applicationDialog').close();
      await loadApplications();
      showToast('Application status updated.');
    } catch (error) {
      console.error('Could not update application status', error);
      showToast(error.message || 'Application status could not be updated.');
      buttons.forEach(function (button) { button.disabled = false; });
    }
  }

  var pendingRemoveStudent = null;

  function openRemoveStudentConfirm(application) {
    if (!application || !application.student_user_id) return;
    pendingRemoveStudent = {
      userId: application.student_user_id,
      name: application.applicant_name || application.student_id || 'this student'
    };
    var textEl = $('confirmRemoveStudentText');
    if (textEl) {
      textEl.textContent = 'Remove ' + pendingRemoveStudent.name + '? This permanently removes their portal account and all related data. They will no longer be able to sign in. This cannot be undone.';
    }
    var dlg = $('confirmRemoveStudentDialog');
    if (dlg) dlg.showModal();
  }

  function closeRemoveStudentConfirm() {
    pendingRemoveStudent = null;
    var dlg = $('confirmRemoveStudentDialog');
    if (dlg && dlg.open) dlg.close();
  }

  function openMobileSidebar() {
    var sb = $('adminSidebar');
    var bd = $('adminSidebarBackdrop');
    if (sb) sb.classList.add('is-open');
    if (bd) bd.hidden = false;
  }
  function closeMobileSidebar() {
    var sb = $('adminSidebar');
    var bd = $('adminSidebarBackdrop');
    if (sb) sb.classList.remove('is-open');
    if (bd) bd.hidden = true;
  }
  var pendingDeleteApplication = null;
  function openDeleteApplicationConfirm(applicationId, applicantName) {
    pendingDeleteApplication = { applicationId: applicationId, applicantName: applicantName || '' };
    var textEl = $('confirmDeleteApplicationText');
    if (textEl) {
      textEl.textContent = 'Permanently delete the application for "' + (applicantName || 'this applicant') + '" and all related records (including linked student account and portal data if present). This cannot be undone.';
    }
    var dialog = $('confirmDeleteApplicationDialog');
    if (dialog && typeof dialog.showModal === 'function') dialog.showModal();
    else if (dialog) dialog.setAttribute('open', '');
  }
  function closeDeleteApplicationConfirm() {
    pendingDeleteApplication = null;
    var dialog = $('confirmDeleteApplicationDialog');
    if (dialog) dialog.close();
  }

  function openEditApplicationForm(app) {
    if (!app) return;
    var html =
      '<div class="modal-head"><div><div class="eyebrow">Edit details</div><h2>Edit application</h2><p class="muted">Changes are saved to the record (and synced to student portal if enrolled).</p></div><button class="modal-close" type="button" aria-label="Close">Close</button></div>' +
      '<form id="editAppForm" class="form-grid" style="margin-top:12px;">' +
      '<label>Applicant’s legal name<input name="applicant_name" maxlength="200" required value="' + escapeHtml(app.applicant_name || '') + '"></label>' +
      '<label>Date of birth<input name="date_of_birth" type="date" required value="' + escapeHtml(app.date_of_birth || '') + '"></label>' +
      '<label>Gender<input name="gender" maxlength="80" value="' + escapeHtml(app.gender || '') + '"></label>' +
      '<label>Applicant phone<input name="applicant_phone" type="tel" maxlength="40" value="' + escapeHtml(app.applicant_phone || '') + '"></label>' +
      '<label>Applicant email<input name="applicant_email" type="email" maxlength="254" value="' + escapeHtml(app.applicant_email || '') + '"></label>' +
      '<label>Home town / address<input name="home_address" maxlength="500" value="' + escapeHtml(app.home_address || '') + '"></label>' +
      '<label>Parent / guardian name<input name="guardian_name" maxlength="200" value="' + escapeHtml(app.guardian_name || '') + '"></label>' +
      '<label>Guardian phone<input name="guardian_phone" type="tel" maxlength="40" value="' + escapeHtml(app.guardian_phone || '') + '"></label>' +
      '<label>Guardian email<input name="guardian_email" type="email" maxlength="254" value="' + escapeHtml(app.guardian_email || '') + '"></label>' +
      '<label>Previous school<input name="previous_school" maxlength="200" value="' + escapeHtml(app.previous_school || '') + '"></label>' +
      '<label>Programme applied for<input name="programme_choice" maxlength="160" required value="' + escapeHtml(app.programme_choice || '') + '"></label>' +
      '<label>House<select name="house"><option value="">No house assigned</option><option value="Axorlu"' + (app.house === 'Axorlu' ? ' selected' : '') + '>Axorlu (Green)</option><option value="Gbordzor"' + (app.house === 'Gbordzor' ? ' selected' : '') + '>Gbordzor (Blue)</option><option value="Wenya"' + (app.house === 'Wenya' ? ' selected' : '') + '>Wenya (Yellow)</option><option value="Tamakloe"' + (app.house === 'Tamakloe' ? ' selected' : '') + '>Tamakloe (Red)</option></select></label>' +
      '<label>Admission year<input name="admission_year" type="number" min="2000" max="9999" step="1" value="' + escapeHtml(app.admission_year || '') + '" placeholder="Optional"></label>' +
      '<label class="full-width">Previous academic results<textarea name="academic_results_notes" rows="4" maxlength="5000">' + escapeHtml((app.academic_results && app.academic_results.notes) || (typeof app.academic_results === 'string' ? app.academic_results : '')) + '</textarea></label>' +
      '<p id="editAppError" class="message error full-width" role="alert"></p>' +
      '<div class="form-actions full-width"><button type="submit" class="button button-primary" id="saveEditAppBtn">Save changes</button></div>' +
      '</form>';
    openModal(html);
    var form = document.getElementById('editAppForm');
    if (!form) return;
    form.addEventListener('submit', async function (ev) {
      ev.preventDefault();
      var btn = document.getElementById('saveEditAppBtn');
      if (btn) btn.disabled = true;
      setMessage('editAppError', '', false);
      var fd = new FormData(form);
      var payload = {
        application_id: app.id,
        applicant_name: String(fd.get('applicant_name') || '').trim(),
        date_of_birth: String(fd.get('date_of_birth') || '').trim(),
        gender: String(fd.get('gender') || '').trim(),
        applicant_phone: String(fd.get('applicant_phone') || '').trim(),
        applicant_email: String(fd.get('applicant_email') || '').trim(),
        home_address: String(fd.get('home_address') || '').trim(),
        guardian_name: String(fd.get('guardian_name') || '').trim(),
        guardian_phone: String(fd.get('guardian_phone') || '').trim(),
        guardian_email: String(fd.get('guardian_email') || '').trim(),
        previous_school: String(fd.get('previous_school') || '').trim(),
        programme_choice: String(fd.get('programme_choice') || '').trim(),
        house: String(fd.get('house') || '').trim(),
        admission_year: String(fd.get('admission_year') || '').trim(),
        academic_results_notes: String(fd.get('academic_results_notes') || '').trim()
      };
      try {
        await invokeStaffAction('admin_update_application', payload);
        closeModal();
        await loadApplications();
        await openApplication(app.id);
        showToast('Application updated.');
      } catch (err) {
        console.error(err);
        setMessage('editAppError', err.message || 'Could not save changes.', true);
      } finally {
        if (btn) btn.disabled = false;
      }
    });
  }
  async function confirmDeleteApplicationAction() {
    if (!pendingDeleteApplication) return;
    var confirmBtn = $('confirmDeleteApplicationBtn');
    if (confirmBtn) confirmBtn.disabled = true;
    try {
      await invokeStaffAction('delete_application_admin', { application_id: pendingDeleteApplication.applicationId });
      closeDeleteApplicationConfirm();
      var appDialog = $('applicationDialog');
      if (appDialog && appDialog.open) appDialog.close();
      await loadApplications();
      showToast('Application deleted.');
    } catch (error) {
      console.error('Could not delete application', error);
      showToast(error.message || 'Application could not be deleted.');
    } finally {
      if (confirmBtn) confirmBtn.disabled = false;
    }
  }

  var pendingPermanentDeleteStudent = null;
  function openPermanentDeleteStudentConfirm(userId, name) {
    pendingPermanentDeleteStudent = { userId: userId, name: name || '' };
    var textEl = $('confirmPermanentDeleteStudentText');
    if (textEl) {
      textEl.textContent = 'Permanently delete ' + (name || 'this student') + '? This removes their account, portal data, and linked admission records/files. This cannot be undone.';
    }
    var dialog = $('confirmPermanentDeleteStudentDialog');
    if (dialog && typeof dialog.showModal === 'function') dialog.showModal();
    else if (dialog) dialog.setAttribute('open', '');
  }
  function closePermanentDeleteStudentConfirm() {
    pendingPermanentDeleteStudent = null;
    var dialog = $('confirmPermanentDeleteStudentDialog');
    if (dialog) dialog.close();
  }
  async function confirmPermanentDeleteStudentAction() {
    if (!pendingPermanentDeleteStudent) return;
    var confirmBtn = $('confirmPermanentDeleteStudentBtn');
    if (confirmBtn) confirmBtn.disabled = true;
    try {
      await invokeStaffAction('permanently_delete_student', { user_id: pendingPermanentDeleteStudent.userId });
      closePermanentDeleteStudentConfirm();
      showToast('Student permanently deleted.');
      await loadDeletedStudents();
    } catch (error) {
      console.error('Could not permanently delete student', error);
      showToast(error.message || 'Could not permanently delete student.');
    } finally {
      if (confirmBtn) confirmBtn.disabled = false;
    }
  }
  var _deletedStudentsCache = [];
  function renderDeletedStudentsList() {
    var tbody = $('deletedStudentsRows');
    var countEl = $('deletedStudentsCount');
    if (!tbody) return;
    var q = ($('deletedStudentsSearch') && $('deletedStudentsSearch').value ? $('deletedStudentsSearch').value : '').trim().toLowerCase();
    var list = _deletedStudentsCache.filter(function (s) {
      if (!q) return true;
      var hay = String(s.full_name || '') + ' ' + String(s.student_id || '');
      return hay.toLowerCase().indexOf(q) !== -1;
    });
    if (countEl) countEl.textContent = list.length + ' of ' + _deletedStudentsCache.length + ' shown';
    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="muted">' + (_deletedStudentsCache.length ? 'No matches for your search.' : 'No deleted students.') + '</td></tr>';
      return;
    }
    tbody.innerHTML = list.map(function (s) {
      var name = escapeHtml(s.full_name || '');
      var sid = escapeHtml(s.student_id || '');
      var prog = escapeHtml([s.programme || '', s.current_level || '', s.form || ''].filter(Boolean).join(' · ')) || '—';
      var delAt = s.deleted_at ? escapeHtml(new Date(s.deleted_at).toLocaleString()) : '—';
      return '<tr>' +
        '<td title="' + name + '">' + name + '</td>' +
        '<td>' + sid + '</td>' +
        '<td>' + prog + '</td>' +
        '<td>' + delAt + '</td>' +
        '<td><div style="display:flex;gap:6px;flex-wrap:wrap;">' +
        '<button class="button button-outline" type="button" data-restore-student="' + escapeHtml(s.user_id) + '" data-restore-name="' + name + '">Restore</button>' +
        '<button class="btn-danger" type="button" data-permanent-delete-student="' + escapeHtml(s.user_id) + '" data-perm-name="' + name + '">Delete permanently</button>' +
        '</div></td>' +
        '</tr>';
    }).join('');
    tbody.querySelectorAll('[data-restore-student]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        var uid = btn.getAttribute('data-restore-student');
        var nm = btn.getAttribute('data-restore-name') || 'this student';
        if (!uid) return;
        if (!window.confirm('Restore ' + nm + '? They will be able to sign in again with the same password.')) return;
        btn.disabled = true;
        try {
          await invokeStaffAction('restore_student', { user_id: uid });
          showToast('Student restored.');
          await loadDeletedStudents();
        } catch (err) {
          console.error(err);
          showToast(err.message || 'Could not restore student.');
        } finally {
          btn.disabled = false;
        }
      });
    });
    tbody.querySelectorAll('[data-permanent-delete-student]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var uid = btn.getAttribute('data-permanent-delete-student');
        var nm = btn.getAttribute('data-perm-name') || 'this student';
        if (!uid) return;
        openPermanentDeleteStudentConfirm(uid, nm);
      });
    });
  }
  async function loadDeletedStudents() {
    var el = $('deletedStudentsMessage');
    if (el) { el.textContent = 'Loading…'; el.classList.remove('error'); }
    try {
      var res = await invokeStaffAction('list_deleted_students', {});
      _deletedStudentsCache = (res && res.students) ? res.students : [];
      renderDeletedStudentsList();
      if (el) el.textContent = _deletedStudentsCache.length ? '' : '';
    } catch (err) {
      console.error(err);
      _deletedStudentsCache = [];
      renderDeletedStudentsList();
      if (el) { el.textContent = err.message || 'Could not load deleted students.'; el.classList.add('error'); }
    }
  }

  async function deleteApplicationFromList(applicationId, applicantName, triggerButton) {
    if (!applicationId) return;
    openDeleteApplicationConfirm(applicationId, applicantName);
  }
  async function confirmRemoveStudentAction() {
    if (!pendingRemoveStudent) return;
    var confirmBtn = $('confirmRemoveStudentBtn');
    if (confirmBtn) confirmBtn.disabled = true;
    try {
      await invokeStaffAction('remove_student', { user_id: pendingRemoveStudent.userId });
      closeRemoveStudentConfirm();
      var appDialog = $('applicationDialog');
      if (appDialog && appDialog.open) appDialog.close();
      await loadApplications();
      showToast('Student removed.');
    } catch (error) {
      console.error('Could not remove student', error);
      showToast(error.message || 'Student could not be removed.');
    } finally {
      if (confirmBtn) confirmBtn.disabled = false;
    }
  }

  async function deleteAdmissionRecord(application) {
    if (!application || !application.id) return;
    openDeleteApplicationConfirm(application.id, application.applicant_name || 'this application');
  }

  var pendingStudentNotice = '';

  function studentNoticeText(info) {
    var text = 'Anlo Technical Institute — Student Portal\n\n' +
      'Student: ' + (info.studentName || 'Student') + (info.studentId ? ' (' + info.studentId + ')' : '') + '\n' +
      'Student ID: ' + (info.studentId || '') + '\n' +
      'Login email: ' + (info.loginEmail || '') + '\n' +
      'Student password: ' + (info.password || '') + '\n' +
      'Portal: ' + (info.loginUrl || 'https://theodoreweto.github.io/student-portal/') + '\n\n' +
      'Sign in with your Student ID and password. Please change your password after first sign-in.';
    var pa = info.parentAccess;
    if (pa && pa.issued) {
      text += '\n\nParent / guardian login\n' +
        'Parent login email: ' + (pa.email || '') + '\n' +
        'Parent password: ' + (pa.password || '') + '\n' +
        'Parent portal: ' + (pa.login_url || 'https://theodoreweto.github.io/student-portal/parent/');
    }
    return text;
  }

  async function copyCredentials() {
    try {
      await navigator.clipboard.writeText(pendingStudentNotice);
      showToast('Student notice copied. Share it privately.');
    } catch (error) {
      console.error('Could not copy student credentials', error);
      showToast('Copy failed. Select and copy the notice manually.');
    }
  }

  var pendingParentNotice = '';

  function parentNoticeText(info) {
    return 'Anlo Technical Institute — Parent Portal\n\n' +
      'Student: ' + (info.studentName || 'Student') + (info.studentId ? ' (' + info.studentId + ')' : '') + '\n' +
      'Login email: ' + (info.email || '') + '\n' +
      'Password: ' + (info.password || '') + '\n' +
      'Portal: ' + (info.login_url || 'https://theodoreweto.github.io/student-portal/parent/') + '\n\n' +
      'Please sign in and change your password after first login. Only officially published results are shown.';
  }

  function showParentAccessDialog(parentAccess, info) {
    var dlg = $('parentCredentialDialog');
    if (!dlg || typeof dlg.showModal !== 'function') return;
    var fields = $('parentCredentialFields');
    var note = $('parentCredentialNote');
    var title = $('parentCredentialTitle');
    if (!parentAccess || !parentAccess.issued) {
      if (title) title.textContent = 'Parent access not issued';
      if (fields) fields.hidden = true;
      if (note) {
        note.textContent = (parentAccess && parentAccess.reason) || 'No guardian email was provided, so no parent login was created.';
        note.hidden = false;
      }
      dlg.showModal();
      return;
    }
    if (title) title.textContent = 'Parent login issued';
    if (note) { note.textContent = ''; note.hidden = true; }
    if (fields) fields.hidden = false;
    var data = Object.assign({}, parentAccess, info || {});
    pendingParentNotice = parentNoticeText(data);
    if ($('parentCredentialStudent')) $('parentCredentialStudent').value = [data.studentName, data.studentId ? '(' + data.studentId + ')' : ''].filter(Boolean).join(' ');
    if ($('parentCredentialEmail')) $('parentCredentialEmail').value = data.email || '';
    if ($('parentCredentialPassword')) $('parentCredentialPassword').value = data.password || '';
    if ($('parentCredentialUrl')) $('parentCredentialUrl').value = data.login_url || 'https://theodoreweto.github.io/student-portal/parent/';
    var wa = $('whatsappParentCredentialsLink');
    if (wa) {
      var digits = String(data.phone || '').replace(/[^0-9]/g, '');
      if (digits) {
        wa.href = 'https://wa.me/' + digits + '?text=' + encodeURIComponent(pendingParentNotice);
        wa.removeAttribute('aria-disabled');
        wa.style.pointerEvents = '';
        wa.style.opacity = '';
        wa.title = '';
      } else {
        wa.removeAttribute('href');
        wa.setAttribute('aria-disabled', 'true');
        wa.style.pointerEvents = 'none';
        wa.style.opacity = '.5';
        wa.title = 'No guardian phone number on record';
      }
    }
    var mail = $('emailParentCredentialsLink');
    if (mail) {
      mail.href = 'mailto:' + encodeURIComponent(data.email || '') +
        '?subject=' + encodeURIComponent('Anlo Technical Institute — Parent Portal login') +
        '&body=' + encodeURIComponent(pendingParentNotice);
    }
    dlg.showModal();
  }

  async function issueParentCredentials(application) {
    if (!application || !application.student_user_id) return;
    try {
      var res = await invokeStaffAction('issue_parent_credentials', { student_user_id: application.student_user_id });
      showParentAccessDialog(res.parent_access, { studentName: application.applicant_name, studentId: application.student_id });
    } catch (error) {
      console.error('Could not issue parent credentials', error);
      showToast(error.message || 'Could not issue parent credentials.');
    }
  }

  var pendingStudentAccessNotice = '';
  var activeStudentAccessApplication = null;

  function studentAccessNoticeText(info) {
    return 'Anlo Technical Institute — Student Portal\n\n' +
      'Student: ' + (info.studentName || 'Student') + (info.studentId ? ' (' + info.studentId + ')' : '') + '\n' +
      'Student ID: ' + (info.studentId || '') + '\n' +
      'Login email: ' + (info.loginEmail || '') + '\n' +
      'Student password: ' + (info.password || '') + '\n' +
      'Portal: ' + (info.login_url || 'https://theodoreweto.github.io/student-portal/') + '\n\n' +
      'Sign in with your Student ID and password. Please change your password after first sign-in.';
  }

  function showStudentAccessDialog(studentAccess, info) {
    var dlg = $('studentCredentialDialog');
    if (!dlg || typeof dlg.showModal !== 'function') return;
    var fields = $('studentCredentialFields');
    var note = $('studentCredentialNote');
    var title = $('studentCredentialTitle');
    if (!studentAccess || !studentAccess.password) {
      if (title) title.textContent = 'Student access not available';
      if (fields) fields.hidden = true;
      if (note) {
        note.textContent = (studentAccess && studentAccess.reason) || 'No student login is available for this record.';
        note.hidden = false;
      }
      dlg.showModal();
      return;
    }
    if (title) title.textContent = studentAccess.reissued ? 'Student login issued' : 'Student access notice';
    if (note) { note.textContent = ''; note.hidden = true; }
    if (fields) fields.hidden = false;
    var data = Object.assign({}, studentAccess, info || {});
    if (!data.studentName) data.studentName = data.full_name || 'Student';
    if (!data.studentId) data.studentId = data.student_id || '';
    if (!data.loginEmail) data.loginEmail = data.login_email || '';
    pendingStudentAccessNotice = studentAccessNoticeText(data);
    if ($('studentCredentialStudent')) $('studentCredentialStudent').value = [data.studentName, data.studentId ? '(' + data.studentId + ')' : ''].filter(Boolean).join(' ');
    if ($('studentCredentialId')) $('studentCredentialId').value = data.studentId || '';
    if ($('studentCredentialEmail')) $('studentCredentialEmail').value = data.loginEmail || '';
    if ($('studentCredentialPassword')) $('studentCredentialPassword').value = data.password || '';
    if ($('studentCredentialUrl')) $('studentCredentialUrl').value = data.login_url || 'https://theodoreweto.github.io/student-portal/';
    var wa = $('whatsappStudentAccessLink');
    if (wa) {
      var digits = String((activeStudentAccessApplication && (activeStudentAccessApplication.guardian_phone || activeStudentAccessApplication.applicant_phone)) || '').replace(/[^0-9]/g, '');
      if (digits) {
        wa.href = 'https://wa.me/' + digits + '?text=' + encodeURIComponent(pendingStudentAccessNotice);
        wa.removeAttribute('aria-disabled');
        wa.style.pointerEvents = ''; wa.style.opacity = ''; wa.title = '';
      } else {
        wa.removeAttribute('href'); wa.setAttribute('aria-disabled', 'true');
        wa.style.pointerEvents = 'none'; wa.style.opacity = '.5'; wa.title = 'No phone number on record';
      }
    }
    var mail = $('emailStudentAccessLink');
    if (mail) {
      mail.href = 'mailto:' + encodeURIComponent(String((activeStudentAccessApplication && (activeStudentAccessApplication.guardian_email || activeStudentAccessApplication.applicant_email)) || '')) +
        '?subject=' + encodeURIComponent('Anlo Technical Institute — Student Portal login') +
        '&body=' + encodeURIComponent(pendingStudentAccessNotice);
    }
    dlg.showModal();
  }

  async function issueStudentCredentials(application, reset) {
    if (!application || !application.student_user_id) return;
    activeStudentAccessApplication = application;
    try {
      var res = await invokeStaffAction('issue_student_credentials', {
        student_user_id: application.student_user_id,
        reset: reset === true
      });
      showStudentAccessDialog(res.student_access, { studentName: application.applicant_name, studentId: application.student_id });
    } catch (error) {
      console.error('Could not load student access notice', error);
      showToast(error.message || 'Could not load student access notice.');
    }
  }

  var ADMIN_VIEW_META = {
    dashboard: ['Dashboard', 'Live database overview of HODs, teacher approvals, and result workflow.'],
    hods: ['HOD Management', 'Only the administrator creates and manages HOD accounts and department assignments.'],
    'teacher-approvals': ['Teacher Approvals', 'Review HOD-submitted teacher registration requests and approve or reject with a reason.'],
    teachers: ['Teachers', 'Approved teacher accounts, active/inactive status, and class/subject assignments.'],
    'hod-submissions': ['HOD Result Submissions', 'All HOD submissions with score review, approval, rejection, and publication status.'],
    'pending-results': ['Pending Result Approvals', 'HOD-submitted results awaiting administrator approval. Scores cannot be edited here.'],
    'approved-results': ['Approved Results', 'Results approved by the administrator and awaiting official publication.'],
    'rejected-results': ['Rejected Results', 'Results rejected by the administrator with mandatory reasons.'],
    'published-results': ['Published Results', 'Officially published results visible to students and parents.'],
    'approval-history': ['Approval History', 'Complete audit trail of HOD submissions, administrator decisions, and publication.'],
    notifications: ['Notifications', 'Requests, result submissions, approval/rejection reasons, and publication notices.'],
    'account-settings': ['Account Settings', 'Administrator account details and password security.'],
    'student-requests': ['Student Requests', 'Review HOD-submitted student account requests and approve or reject.'],
    applications: ['Applications', 'Review applications, update status, and enroll accepted applicants.'],
    departments: ['Departments / programmes', 'Create departments and add subjects/courses for each department.'],
    'edit-department': ['Edit department', 'Update the department details and save your changes.'],
    'edit-subject': ['Edit subject / course', 'Update the subject details and save your changes.'],
    'deleted-students': ['Deleted students', 'Restore students who were removed from the portal (same password is kept).'],
    'data-manager': ['Data & recycle bin', 'Edit or delete any record in your access, then recover or permanently delete items from the recycle bin.'],
    'new-application': ['New application', 'Record full application details. You can enroll from Applications after acceptance.']
  };

  var SIDEBAR_STATE_KEY = 'atiAdminSidebarGroups';
  var collapsedSidebarGroups = {};
  try { collapsedSidebarGroups = JSON.parse(localStorage.getItem(SIDEBAR_STATE_KEY) || '{}') || {}; } catch (e) { collapsedSidebarGroups = {}; }
  function saveSidebarGroups() {
    try { localStorage.setItem(SIDEBAR_STATE_KEY, JSON.stringify(collapsedSidebarGroups)); } catch (e) {}
  }
  function applySidebarGroups() {
    document.querySelectorAll('[data-sidebar-group]').forEach(function (group) {
      var key = group.getAttribute('data-sidebar-group');
      var collapsed = !!collapsedSidebarGroups[key];
      group.classList.toggle('is-collapsed', collapsed);
      var toggle = group.querySelector('.sidebar-group-toggle');
      if (toggle) toggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    });
  }
  function ensureSidebarGroupVisible(viewId) {
    var link = document.querySelector('[data-admin-nav="' + viewId + '"]');
    var group = link && link.closest('[data-sidebar-group]');
    if (group && collapsedSidebarGroups[group.getAttribute('data-sidebar-group')]) {
      collapsedSidebarGroups[group.getAttribute('data-sidebar-group')] = false;
      applySidebarGroups();
      saveSidebarGroups();
    }
  }

  function setAdminView(viewId) {
    ensureSidebarGroupVisible(viewId);
    document.querySelectorAll('[data-admin-view]').forEach(function (v) {
      v.hidden = v.getAttribute('data-admin-view') !== viewId;
    });
    document.querySelectorAll('[data-admin-nav]').forEach(function (btn) {
      var active = btn.getAttribute('data-admin-nav') === viewId;
      btn.classList.toggle('active', active);
      if (active) btn.setAttribute('aria-current', 'page'); else btn.removeAttribute('aria-current');
    });
    var meta = ADMIN_VIEW_META[viewId] || ADMIN_VIEW_META.dashboard;
    var title = $('adminViewTitle'); var desc = $('adminViewDesc');
    if (title) title.textContent = meta[0];
    if (desc) desc.textContent = meta[1];
    if (viewId === 'dashboard') loadDashboardStats();
    else if (viewId === 'hods') loadStaff();
    else if (viewId === 'teacher-approvals') loadTeacherRequests();
    else if (viewId === 'teachers') loadStaff();
    else if (viewId === 'student-requests') loadStudentRequests();
    else if (viewId === 'applications') loadApplications();
    else if (viewId === 'departments') loadDepartments();
    else if (viewId === 'deleted-students') loadDeletedStudents();
    else if (['hod-submissions', 'pending-results', 'approved-results', 'rejected-results', 'published-results'].indexOf(viewId) !== -1) {
      mountSubmissionsView(viewId);
      loadSubmissions();
      loadResultBatches();
      loadResultSettings();
    }
    else if (viewId === 'approval-history') loadApprovalHistory();
    else if (viewId === 'notifications') loadAdminNotifications();
    else if (viewId === 'account-settings') loadAccountSettings();
    else if (viewId === 'data-manager' && window.ATI_DATA_MANAGER) {
      if (!window.__atiDataManager) {
        window.__atiDataManager = window.ATI_DATA_MANAGER.mount({ container: $('atiDataManager'), client: client, onToast: showToast });
      } else window.__atiDataManager.refresh();
    }
    closeMobileSidebar();
  }

  async function createApplication(event) {
    event.preventDefault();
    var form = event.currentTarget;
    var button = $('saveApplicationButton');
    var values = new FormData(form);
    var application = {};
    values.forEach(function (value, key) { application[key] = String(value).trim(); });
    button.disabled = true;
    setMessage('applicationError', '', false);
    try {
      await invokeStaffAction('create_application', { application: application });
      form.reset();
      await loadApplications();
      setAdminView('applications');
      showToast('Application recorded.');
    } catch (error) {
      console.error('Could not record admissions application', error);
      setMessage('applicationError', error.message || 'The application could not be saved.', true);
    } finally {
      button.disabled = false;
    }
  }

  // ---- Departments / programmes management ----
  var departmentState = { departments: [], selectedId: '' };

  async function loadDepartments() {
    try {
      var res = await invokeStaffAction('list_departments', {});
      departmentState.departments = res.departments || [];
      renderDepartments();
      setMessage('departmentMessage', '', false);
    } catch (e) { console.error(e); setMessage('departmentMessage', e.message || 'Could not load departments.', true); }
  }

  function renderDepartments() {
    var list = $('departmentsList');
    var sel = $('selectedDepartmentSelect');
    var depts = departmentState.departments || [];
    if (sel) {
      var prev = sel.value || departmentState.selectedId || '';
      sel.innerHTML = '<option value="">Select a department</option>' + depts.map(function(d){
        return '<option value="'+escapeHtml(d.id)+'">'+escapeHtml(d.name)+(d.is_active===false?' (Inactive)':'')+'</option>';
      }).join('');
      if (prev && depts.some(function(d){ return d.id === prev; })) sel.value = prev;
      departmentState.selectedId = sel.value || '';
    }
    if (!list) return;
    if (!depts.length) { list.innerHTML = '<p class="muted">No departments/programmes created yet.</p>'; return; }
    list.innerHTML = depts.map(function(d){
      var subjects = d.subjects || [];
      var active = d.is_active !== false;
      var subjHtml = subjects.length ? '<div class="subject-list">' + subjects.map(function(s){
        var sActive = s.is_active !== false;
        var type = (s.subject_type || 'core').toLowerCase();
        var typeLabel = type === 'elective' ? 'Elective' : 'Core';
        return '<div class="subject-row' + (sActive ? '' : ' is-inactive') + '">'
          + '<div class="subject-main">'
          +   '<div class="subject-name-line">'
          +     '<span class="subject-name">' + escapeHtml(s.subject_name) + '</span>'
          +     (s.subject_code ? '<span class="subject-code">' + escapeHtml(s.subject_code) + '</span>' : '')
          +   '</div>'
          +   '<div class="subject-meta">'
          +     '<span class="subject-kind subject-kind-' + (type==='elective'?'elective':'core') + '">' + escapeHtml(typeLabel) + '</span>'
          +     '<span class="subject-state' + (sActive ? '' : ' is-off') + '">' + (sActive ? 'Active' : 'Inactive') + '</span>'
          +   '</div>'
          + '</div>'
          + '<div class="subject-actions">'
          +   '<button type="button" class="subject-action-btn" data-subject-edit="'+escapeHtml(s.id)+'" data-subject-name="'+escapeHtml(s.subject_name)+'" data-subject-code="'+escapeHtml(s.subject_code||'')+'" data-subject-type="'+escapeHtml(s.subject_type||'core')+'">Edit</button>'
          +   '<button type="button" class="subject-action-btn" data-subject-toggle="'+escapeHtml(s.id)+'" data-subject-active="'+(sActive?'1':'0')+'">'+(sActive?'Disable':'Enable')+'</button>'
          +   '<button type="button" class="subject-action-btn subject-action-danger" data-subject-delete="'+escapeHtml(s.id)+'" data-subject-name="'+escapeHtml(s.subject_name)+'">Delete</button>'
          + '</div>'
          + '</div>';
      }).join('') + '</div>' : '<p class="muted subject-empty">No subjects/courses added yet.</p>';
      return '<section class="dept-card' + (active ? '' : ' is-inactive') + '">'
        + '<div class="dept-card-head">'
        +   '<div class="dept-card-main">'
        +     '<div class="dept-name-row"><h3 class="dept-name">'+escapeHtml(d.name)+'</h3>' + (d.code ? '<span class="dept-code">'+escapeHtml(d.code)+'</span>' : '') + '</div>'
        +     (d.description ? '<p class="dept-desc">'+escapeHtml(d.description)+'</p>' : '')
        +     '<div class="dept-meta"><span class="dept-state' + (active ? '' : ' is-off') + '">' + (active ? 'Active' : 'Inactive') + '</span><span class="dept-count">'+subjects.length+' subject' + (subjects.length===1?'':'s') + '</span></div>'
        +   '</div>'
        +   '<div class="dept-actions">'
        +     '<button type="button" class="dept-action-btn" data-open-dept="'+escapeHtml(d.id)+'">Manage subjects</button>'
        +     '<button type="button" class="dept-action-btn" data-edit-dept="'+escapeHtml(d.id)+'">Edit</button>'
        +     '<button type="button" class="dept-action-btn" data-dept-toggle="'+escapeHtml(d.id)+'" data-dept-active="'+(active?'1':'0')+'">'+(active?'Deactivate':'Activate')+'</button>'
        +     '<button type="button" class="dept-action-btn dept-action-danger" data-dept-delete="'+escapeHtml(d.id)+'" data-dept-name="'+escapeHtml(d.name)+'">Delete</button>'
        +   '</div>'
        + '</div>'
        + '<div class="dept-subjects-head"><span>Subjects / courses</span></div>'
        + subjHtml
        + '</section>';
    }).join('');

    list.querySelectorAll('[data-open-dept]').forEach(function(btn){
      btn.addEventListener('click', function(){
        var id = btn.getAttribute('data-open-dept');
        departmentState.selectedId = id;
        if ($('selectedDepartmentSelect')) $('selectedDepartmentSelect').value = id;
        var form = $('addDepartmentSubjectForm'); if (form) form.scrollIntoView({behavior:'smooth', block:'start'});
      });
    });
    list.querySelectorAll('[data-edit-dept]').forEach(function(btn){
      btn.addEventListener('click', function(){ openEditDepartmentPanel(btn.getAttribute('data-edit-dept')); });
    });
    list.querySelectorAll('[data-dept-toggle]').forEach(function(btn){
      btn.addEventListener('click', async function(){
        btn.disabled = true;
        try { await invokeStaffAction('set_department_status', { department_id: btn.getAttribute('data-dept-toggle'), is_active: btn.getAttribute('data-dept-active') !== '1' }); await loadDepartments(); showToast('Department updated.'); }
        catch(e){ console.error(e); showToast(e.message || 'Could not update department.'); btn.disabled=false; }
      });
    });
    list.querySelectorAll('[data-subject-edit]').forEach(function(btn){
      btn.addEventListener('click', function(){
        openEditSubjectPanel(btn.getAttribute('data-subject-edit'));
      });
    });
    list.querySelectorAll('[data-subject-toggle]').forEach(function(btn){
      btn.addEventListener('click', async function(){
        btn.disabled = true;
        try { await invokeStaffAction('set_department_subject_status', { subject_id: btn.getAttribute('data-subject-toggle'), is_active: btn.getAttribute('data-subject-active') !== '1' }); await loadDepartments(); showToast('Subject updated.'); }
        catch(e){ console.error(e); showToast(e.message || 'Could not update subject.'); btn.disabled=false; }
      });
    });
    list.querySelectorAll('[data-dept-delete]').forEach(function(btn){
      btn.addEventListener('click', async function(){
        var name = btn.getAttribute('data-dept-name') || 'this department';
        if (!window.confirm('Delete department "' + name + '"? This permanently removes the department and is blocked while subjects, classes, HODs, students, or records still reference it.')) return;
        btn.disabled = true;
        try { await invokeStaffAction('delete_department', { department_id: btn.getAttribute('data-dept-delete') }); await loadDepartments(); showToast('Department deleted.'); }
        catch(e){ console.error(e); showToast(e.message || 'Could not delete department.'); btn.disabled=false; }
      });
    });
    list.querySelectorAll('[data-subject-delete]').forEach(function(btn){
      btn.addEventListener('click', async function(){
        var name = btn.getAttribute('data-subject-name') || 'this subject';
        if (!window.confirm('Delete subject "' + name + '"? This permanently removes the subject and is blocked while teacher assignments, scores, or submissions reference it.')) return;
        btn.disabled = true;
        try { await invokeStaffAction('delete_department_subject', { subject_id: btn.getAttribute('data-subject-delete') }); await loadDepartments(); showToast('Subject deleted.'); }
        catch(e){ console.error(e); showToast(e.message || 'Could not delete subject.'); btn.disabled=false; }
      });
    });
  }

  async function handleCreateDepartment(e) {
    e.preventDefault();
    var btn = e.target.querySelector('button[type="submit"]');
    setMessage('departmentMessage','',false);
    if (btn) btn.disabled = true;
    try {
      var created = await invokeStaffAction('create_department', {
        name: $('departmentName').value.trim(),
        code: $('departmentCode').value.trim(),
        description: $('departmentDescription').value.trim()
      });
      e.target.reset();
      setMessage('departmentMessage','Department created. Select it to add subjects/courses.',false);
      showToast('Department created.');
      await loadDepartments();
      if (created && created.id) {
        departmentState.selectedId = created.id;
        if ($('selectedDepartmentSelect')) $('selectedDepartmentSelect').value = created.id;
      }
    } catch(err){ console.error(err); setMessage('departmentMessage', err.message || 'Could not create department.', true); }
    finally { if (btn) btn.disabled = false; }
  }

  async function handleAddDepartmentSubject(e) {
    e.preventDefault();
    var btn = e.target.querySelector('button[type="submit"]');
    setMessage('departmentSubjectMessage','',false);
    var departmentId = $('selectedDepartmentSelect') ? $('selectedDepartmentSelect').value : '';
    if (!departmentId) { setMessage('departmentSubjectMessage','Select a department first.', true); return; }
    if (btn) btn.disabled = true;
    try {
      await invokeStaffAction('add_department_subject', {
        department_id: departmentId,
        subject_name: $('departmentSubjectName').value.trim(),
        subject_code: $('departmentSubjectCode').value.trim(),
        subject_type: $('departmentSubjectType').value
      });
      $('departmentSubjectName').value=''; $('departmentSubjectCode').value=''; $('departmentSubjectType').value='core';
      setMessage('departmentSubjectMessage','Subject added to department.',false);
      showToast('Subject added.');
      await loadDepartments();
    } catch(err){ console.error(err); setMessage('departmentSubjectMessage', err.message || 'Could not add subject.', true); }
    finally { if (btn) btn.disabled = false; }
  }

  function openEditDepartmentPanel(id) {
    var dept = (departmentState.departments || []).find(function(d){ return d.id === id; });
    if (!dept) return;
    $('editDepartmentId').value = dept.id;
    $('editDepartmentName').value = dept.name || '';
    $('editDepartmentCode').value = dept.code || '';
    $('editDepartmentDescription').value = dept.description || '';
    setMessage('editDepartmentMessage','',false);
    $('editDepartmentMeta').textContent = 'Editing: ' + (dept.name || 'Department');
    var dlg = $('editDepartmentDialog');
    if (dlg && typeof dlg.showModal === 'function') dlg.showModal();
    else if (dlg) dlg.setAttribute('open', '');
  }
  function closeEditDepartmentPanel() {
    $('editDepartmentId').value = '';
    if ($('editDepartmentForm')) $('editDepartmentForm').reset();
    setMessage('editDepartmentMessage','',false);
    var dlg = $('editDepartmentDialog');
    if (dlg && dlg.open) dlg.close();
  }
  async function handleEditDepartment(e) {
    e.preventDefault();
    var btn = e.target.querySelector('button[type="submit"]');
    var id = $('editDepartmentId').value;
    if (!id) return;
    setMessage('editDepartmentMessage','',false);
    if (btn) btn.disabled = true;
    try {
      await invokeStaffAction('update_department', {
        department_id: id,
        name: $('editDepartmentName').value.trim(),
        code: $('editDepartmentCode').value.trim(),
        description: $('editDepartmentDescription').value.trim()
      });
      showToast('Department updated.');
      closeEditDepartmentPanel();
      await loadDepartments();
    } catch(err) { console.error(err); setMessage('editDepartmentMessage', err.message || 'Could not update department.', true); }
    finally { if (btn) btn.disabled = false; }
  }

  function openEditSubjectPanel(id) {
    var subj = null;
    (departmentState.departments || []).some(function(d){
      return (d.subjects || []).some(function(s){ if (s.id === id) { subj = s; subj._deptName = d.name; return true; } return false; });
    });
    if (!subj) return;
    $('editSubjectId').value = subj.id;
    $('editSubjectName').value = subj.subject_name || '';
    $('editSubjectCode').value = subj.subject_code || '';
    $('editSubjectType').value = (subj.subject_type || 'core').toLowerCase();
    setMessage('editSubjectMessage','',false);
    $('editSubjectMeta').textContent = (subj._deptName ? subj._deptName + ' · ' : '') + (subj.subject_name || 'Subject');
    var dlg = $('editSubjectDialog');
    if (dlg && typeof dlg.showModal === 'function') dlg.showModal();
    else if (dlg) dlg.setAttribute('open', '');
  }
  function closeEditSubjectPanel() {
    $('editSubjectId').value = '';
    if ($('editSubjectForm')) $('editSubjectForm').reset();
    setMessage('editSubjectMessage','',false);
    var dlg = $('editSubjectDialog');
    if (dlg && dlg.open) dlg.close();
  }
  async function handleEditSubject(e) {
    e.preventDefault();
    var btn = e.target.querySelector('button[type="submit"]');
    var id = $('editSubjectId').value;
    if (!id) return;
    setMessage('editSubjectMessage','',false);
    if (btn) btn.disabled = true;
    try {
      await invokeStaffAction('update_department_subject', {
        subject_id: id,
        subject_name: $('editSubjectName').value.trim(),
        subject_code: $('editSubjectCode').value.trim(),
        subject_type: $('editSubjectType').value
      });
      showToast('Subject updated.');
      closeEditSubjectPanel();
      await loadDepartments();
    } catch(err) { console.error(err); setMessage('editSubjectMessage', err.message || 'Could not update subject.', true); }
    finally { if (btn) btn.disabled = false; }
  }

  // ---- Staff management (HOD/Teacher accounts) ----
  var staffState = { teachers: [], hods: [], assignments: [], options: { classes:[], programmes:[], departments:[], semesters:[] } };


  var teacherRequests = [];
  var teacherSelfRegistrations = [];

  function renderTeacherSelfRegistrations() {
    var body = $('teacherSelfRegRows');
    if (!body) return;
    var counts = { pending: 0, approved: 0, rejected: 0, suspended: 0 };
    (teacherSelfRegistrations || []).forEach(function (r) {
      var k = String(r.approval_status || r.status || 'pending').toLowerCase();
      if (counts[k] != null) counts[k]++;
    });
    var summary = $('teacherSelfRegSummary');
    if (summary) summary.textContent = 'Pending: ' + counts.pending + ' · Approved: ' + counts.approved + ' · Rejected: ' + counts.rejected + ' · Suspended: ' + counts.suspended;
    var filter = ($('teacherSelfRegStatusFilter') || {}).value || '';
    var list = filter ? teacherSelfRegistrations.filter(function (r) { return String(r.approval_status || r.status || 'pending').toLowerCase() === filter; }) : teacherSelfRegistrations;
    if (!list.length) { body.innerHTML = '<tr><td colspan="5" class="muted">No teacher registrations found for this filter.</td></tr>'; return; }
    body.innerHTML = list.map(function(r){
      var status = String(r.approval_status || r.status || 'pending').toLowerCase();
      var label = status === 'approved' ? 'Approved' : (status === 'rejected' ? 'Rejected' : (status === 'suspended' ? 'Suspended' : 'Pending'));
      var pill = '<span class="status status-' + (status==='approved'?'approved':(status==='rejected'||status==='suspended'?'rejected':'pending')) + '">' + label + '</span>';
      var who = escapeHtml(r.full_name || '—') + '<div class="muted" style="font-size:12px;">' + escapeHtml(r.email || '') + '</div>';
      var contact = escapeHtml(r.email || '—') + (r.phone ? '<div class="muted" style="font-size:12px;">' + escapeHtml(r.phone) + '</div>' : '');
      var when = r.created_at ? new Date(r.created_at).toLocaleString() : '—';
      var actions = status === 'pending'
        ? '<button class="button button-primary btn-sm" data-selfreg-approve="'+escapeHtml(r.user_id)+'">Approve</button> <button class="button button-outline btn-sm" data-selfreg-reject="'+escapeHtml(r.user_id)+'">Reject</button>'
        : (status === 'approved' ? '<button class="button button-outline btn-sm" data-selfreg-suspend="'+escapeHtml(r.user_id)+'">Suspend</button>' : '<span class="muted">—</span>');
      return '<tr><td>'+who+'</td><td>'+contact+'</td><td>'+escapeHtml(when)+'</td><td>'+pill+'</td><td style="white-space:nowrap;">'+actions+'</td></tr>';
    }).join('');
    body.querySelectorAll('[data-selfreg-approve]').forEach(function(btn){
      btn.addEventListener('click', async function(){
        if (!window.confirm('Approve this teacher account? The teacher will be able to sign in.')) return;
        btn.disabled=true;
        try { await invokeStaffAction('approve_teacher_registration', { user_id: btn.getAttribute('data-selfreg-approve') }); await loadTeacherRequests(); showToast('Teacher approved.'); }
        catch(e){ console.error(e); showToast(e.message || 'Could not approve teacher.'); btn.disabled=false; }
      });
    });
    body.querySelectorAll('[data-selfreg-reject]').forEach(function(btn){
      btn.addEventListener('click', function(){
        openAdminReasonDialog({
          title: 'Reject teacher registration',
          desc: 'Give a clear reason. The teacher will see this decision and reason.',
          confirmLabel: 'Reject registration',
          onConfirm: async function (reason) {
            btn.disabled = true;
            try {
              await invokeStaffAction('reject_teacher_registration', { user_id: btn.getAttribute('data-selfreg-reject'), reason: reason });
              await loadTeacherRequests();
              showToast('Teacher registration rejected.');
            } catch (e) { console.error(e); showToast(e.message || 'Could not reject teacher.'); btn.disabled = false; }
          }
        });
      });
    });
    body.querySelectorAll('[data-selfreg-suspend]').forEach(function(btn){
      btn.addEventListener('click', async function(){
        if (!window.confirm('Suspend this teacher account? They will lose access to protected teacher features.')) return;
        btn.disabled=true;
        try { await invokeStaffAction('suspend_teacher_registration', { user_id: btn.getAttribute('data-selfreg-suspend') }); await loadTeacherRequests(); showToast('Teacher suspended.'); }
        catch(e){ console.error(e); showToast(e.message || 'Could not suspend teacher.'); btn.disabled=false; }
      });
    });
  }

  function renderTeacherRequests() {
    var body = $('teacherRequestRows');
    if (!body) return;
    var counts = { pending: 0, approved: 0, rejected: 0 };
    teacherRequests.forEach(function (r) { var k = String(r.status || 'pending').toLowerCase(); if (counts[k] != null) counts[k]++; });
    var summary = $('teacherRequestSummary');
    if (summary) summary.textContent = 'Pending: ' + counts.pending + ' · Approved: ' + counts.approved + ' · Rejected: ' + counts.rejected + ' (Active/inactive teacher accounts are under Teachers).';
    var filter = ($('teacherRequestStatusFilter') || {}).value || '';
    var list = filter ? teacherRequests.filter(function (r) { return String(r.status || 'pending').toLowerCase() === filter; }) : teacherRequests;
    if (!list.length) { body.innerHTML = '<tr><td colspan="6" class="muted">No matching teacher requests.</td></tr>'; return; }
    body.innerHTML = list.map(function(r){
      var status = String(r.status || 'pending').toLowerCase();
      var label = status === 'approved' ? 'Approved' : (status === 'rejected' ? 'Rejected' : 'Pending');
      var pill = '<span class="status status-' + (status==='approved'?'approved':(status==='rejected'?'rejected':'pending')) + '">' + escapeHtml(label) + '</span>' +
        (status === 'rejected' && r.admin_note ? '<div class="muted" style="font-size:12px;white-space:normal;">Reason: ' + escapeHtml(r.admin_note) + '</div>' : '');
      var assignment = [r.department || r.programme, r.class_name, r.subject, r.semester_name, r.academic_year].filter(Boolean).join(' · ');
      var actions = status === 'pending'
        ? '<button class="button button-outline" type="button" data-approve-teacher-request="' + escapeHtml(r.id) + '">Review / approve</button>'
        : '<span class="muted">—</span>';
      return '<tr>' +
        '<td>' + escapeHtml(r.full_name || '') + '</td>' +
        '<td>' + escapeHtml(r.email || '') + '</td>' +
        '<td>' + escapeHtml(assignment || '—') + '</td>' +
        '<td>' + escapeHtml(r.hod_department || '—') + '</td>' +
        '<td>' + pill + '</td>' +
        '<td>' + actions + '</td>' +
      '</tr>';
    }).join('');
  }

  async function loadTeacherRequests() {
    var body = $('teacherRequestRows');
    var body2 = $('teacherSelfRegRows');
    if (body) body.innerHTML = '<tr><td colspan="6" class="muted">Loading…</td></tr>';
    if (body2) body2.innerHTML = '<tr><td colspan="6" class="muted">Loading…</td></tr>';
    try {
      var res = await invokeStaffAction('list_teacher_requests', {});
      teacherRequests = res.requests || [];
      teacherSelfRegistrations = res.registrations || [];
      renderTeacherRequests();
      renderTeacherSelfRegistrations();
    } catch (e) {
      console.error(e);
      if (body) body.innerHTML = '<tr><td colspan="6" class="muted">Could not load teacher requests.</td></tr>';
      if (body2) body2.innerHTML = '<tr><td colspan="6" class="muted">Could not load registrations.</td></tr>';
      var summary = $('teacherRequestSummary');
      if (summary) summary.textContent = 'Could not load teacher requests.';
      var s2 = $('teacherSelfRegSummary');
      if (s2) s2.textContent = 'Could not load registrations.';
    }
  }

  function openApproveTeacherRequest(requestId) {
    var req = (teacherRequests || []).find(function(r){ return r.id === requestId; });
    if (!req) return;
    $('approveTeacherRequestId').value = req.id;
    $('approveTeacherRequestPassword').value = '';
    $('approveTeacherRequestNote').value = '';
    $('approveTeacherRequestMeta').textContent = (req.full_name || '') + ' (' + (req.email || '') + ')' + (req.department ? ' • ' + req.department : '') + (req.hod_department ? ' • Requested by HOD dept: ' + req.hod_department : '');
    var panel = $('approveTeacherRequestPanel'); if (panel) panel.hidden = false;
    var msg = $('approveTeacherRequestMessage'); if (msg) { msg.textContent = ''; msg.classList.remove('error'); }
    panel && panel.scrollIntoView({behavior:'smooth', block:'start'});
  }

  async function approveTeacherRequest(e) {
    e.preventDefault();
    var msg = $('approveTeacherRequestMessage'); if (msg) { msg.textContent = ''; msg.classList.remove('error'); }
    var requestId = $('approveTeacherRequestId').value;
    var password = $('approveTeacherRequestPassword').value;
    var note = $('approveTeacherRequestNote').value.trim();
    if (!requestId) return;
    try {
      await invokeStaffAction('approve_teacher_request', { request_id: requestId, password: password, admin_note: note });
      if (msg) msg.textContent = 'Teacher account created and request approved.';
      showToast('Teacher account created.');
      $('approveTeacherRequestPanel').hidden = true;
      await loadTeacherRequests();
      await loadStaff();
    } catch (err) {
      console.error(err);
      if (msg) { msg.textContent = err.message || 'Could not approve request.'; msg.classList.add('error'); }
    }
  }

  async function rejectTeacherRequest() {
    var msg = $('approveTeacherRequestMessage'); if (msg) { msg.textContent = ''; msg.classList.remove('error'); }
    var requestId = $('approveTeacherRequestId').value;
    var note = $('approveTeacherRequestNote').value.trim();
    if (!requestId) return;
    if (!note.trim()) { if (msg) { msg.textContent = 'Enter the rejection reason in the field above before rejecting.'; msg.classList.add('error'); } return; }
    try {
      await invokeStaffAction('reject_teacher_request', { request_id: requestId, admin_note: note.trim() });
      showToast('Teacher request rejected.');
      $('approveTeacherRequestPanel').hidden = true;
      await loadTeacherRequests();
    } catch (err) {
      console.error(err);
      if (msg) { msg.textContent = err.message || 'Could not reject request.'; msg.classList.add('error'); }
    }
  }
  var studentRequests = [];
  var studentRequestFilters = { department: '', class_name: '', status: 'pending' };

  function studentRequestDeptValue(r) { return String(r.department || r.programme || r.hod_department || '').trim(); }
  function studentRequestClassValue(r) { return String(r.class_name || '').trim(); }

  function updateStudentRequestFilterOptions() {
    var deptSel = $('studentRequestDeptFilter');
    var classSel = $('studentRequestClassFilter');
    var statusSel = $('studentRequestStatusFilter');
    if (statusSel && statusSel.value !== studentRequestFilters.status) statusSel.value = studentRequestFilters.status;
    if (deptSel) {
      var prevDept = deptSel.value || studentRequestFilters.department || '';
      var depts = Object.keys(studentRequests.reduce(function(acc, r){ var v = studentRequestDeptValue(r); if (v) acc[v]=true; return acc; }, {})).sort();
      deptSel.innerHTML = '<option value="">All departments</option>' + depts.map(function(d){ return '<option value="'+escapeHtml(d)+'">'+escapeHtml(d)+'</option>'; }).join('');
      if (prevDept && depts.indexOf(prevDept) >= 0) deptSel.value = prevDept; else deptSel.value = '';
      studentRequestFilters.department = deptSel.value || '';
    }
    if (classSel) {
      var prevClass = classSel.value || studentRequestFilters.class_name || '';
      var classPool = studentRequests.filter(function(r){ return !studentRequestFilters.department || studentRequestDeptValue(r) === studentRequestFilters.department; });
      var classes = Object.keys(classPool.reduce(function(acc, r){ var v = studentRequestClassValue(r); if (v) acc[v]=true; return acc; }, {})).sort();
      classSel.innerHTML = '<option value="">All classes</option>' + classes.map(function(c){ return '<option value="'+escapeHtml(c)+'">'+escapeHtml(c)+'</option>'; }).join('');
      if (prevClass && classes.indexOf(prevClass) >= 0) classSel.value = prevClass; else classSel.value = '';
      studentRequestFilters.class_name = classSel.value || '';
    }
  }

  function filteredStudentRequests() {
    return (studentRequests || []).filter(function(r){
      if (studentRequestFilters.status && String(r.status || 'pending').toLowerCase() !== studentRequestFilters.status) return false;
      if (studentRequestFilters.department && studentRequestDeptValue(r) !== studentRequestFilters.department) return false;
      if (studentRequestFilters.class_name && studentRequestClassValue(r) !== studentRequestFilters.class_name) return false;
      return true;
    });
  }

  function renderStudentRequests() {
    var root = $('studentRequestGroups');
    if (!root) return;
    updateStudentRequestFilterOptions();
    var rows = filteredStudentRequests();
    var summary = $('studentRequestSummary');
    if (summary) {
      summary.textContent = rows.length + ' request(s) shown' +
        (studentRequestFilters.department ? ' · Department: ' + studentRequestFilters.department : ' · All departments') +
        (studentRequestFilters.class_name ? ' · Class: ' + studentRequestFilters.class_name : ' · All classes') +
        (studentRequestFilters.status ? ' · ' + studentRequestFilters.status : ' · all statuses');
    }
    if (!rows.length) { root.innerHTML = '<p class="muted">No student requests match the selected department/class.</p>'; return; }
    var groups = [];
    var map = {};
    rows.forEach(function(r){
      var dept = studentRequestDeptValue(r) || 'Unspecified department';
      var cls = studentRequestClassValue(r) || 'Unspecified class';
      var key = dept + '||' + cls;
      if (!map[key]) { map[key] = { department: dept, class_name: cls, items: [] }; groups.push(map[key]); }
      map[key].items.push(r);
    });
    root.innerHTML = groups.map(function(g){
      var body = g.items.map(function(r){
        var status = String(r.status || 'pending').toLowerCase();
        var label = status === 'approved' ? 'Approved' : (status === 'rejected' ? 'Rejected' : 'Pending');
        var pill = '<span class="status status-' + (status==='approved'?'approved':(status==='rejected'?'rejected':'pending')) + '">' + escapeHtml(label) + '</span>';
        var actions = status === 'pending'
          ? '<button class="button button-outline" type="button" data-approve-student-request="' + escapeHtml(r.id) + '">Review / approve</button>'
          : '<span class="muted">—</span>';
        var details = [r.gender, r.phone, r.contact_email].filter(Boolean).join(' · ');
        return '<tr>' +
          '<td>' + escapeHtml(r.full_name || '') + '</td>' +
          '<td>' + escapeHtml(details || '—') + '</td>' +
          '<td>' + escapeHtml(r.hod_department || '—') + '</td>' +
          '<td>' + pill + '</td>' +
          '<td>' + escapeHtml(r.approved_student_id || '—') + '</td>' +
          '<td>' + actions + '</td>' +
        '</tr>';
      }).join('');
      return '<section class="card" style="padding:14px;margin-top:10px;border:1px solid #e5e7eb;box-shadow:none;">'
        + '<div style="display:flex;justify-content:space-between;gap:12px;align-items:flex-start;flex-wrap:wrap;margin-bottom:10px;">'
        + '<div><div style="font-weight:700;color:#172b4d;">' + escapeHtml(g.department) + ' <span class="muted">· ' + escapeHtml(g.class_name) + '</span></div>'
        + '<div class="muted" style="margin-top:4px;">' + g.items.length + ' student request(s)</div></div>'
        + '</div>'
        + '<div class="table-wrap"><table><thead><tr><th>Student</th><th>Details</th><th>Requested by (HOD dept)</th><th>Status</th><th>Student ID</th><th>Action</th></tr></thead><tbody>' + body + '</tbody></table></div>'
        + '</section>';
    }).join('');
  }

  async function loadStudentRequests() {
    try {
      var res = await invokeStaffAction('list_student_requests', {});
      studentRequests = res.requests || [];
      renderStudentRequests();
    } catch (e) {
      console.error(e);
      var root = $('studentRequestGroups');
      if (root) root.innerHTML = '<p class="muted">Could not load student requests.</p>';
      var msg = $('studentRequestAdminMessage'); if (msg) { msg.textContent = e.message || 'Could not load student requests.'; msg.classList.add('error'); }
    }
  }

  function openApproveStudentRequest(requestId) {
    var req = (studentRequests || []).find(function(r){ return r.id === requestId; });
    if (!req) return;
    $('approveStudentRequestId').value = req.id;
    $('approveStudentRequestNote').value = '';
    var info = [req.full_name, req.department || req.programme, req.class_name, req.house].filter(Boolean).join(' · ');
    $('approveStudentRequestMeta').textContent = info + (req.hod_department ? ' • Requested by HOD dept: ' + req.hod_department : '');
    var panel = $('approveStudentRequestPanel'); if (panel) panel.hidden = false;
    var msg = $('approveStudentRequestMessage'); if (msg) { msg.textContent = ''; msg.classList.remove('error'); }
    panel && panel.scrollIntoView({behavior:'smooth', block:'start'});
  }

  async function approveStudentRequest(e) {
    e.preventDefault();
    var msg = $('approveStudentRequestMessage'); if (msg) { msg.textContent = ''; msg.classList.remove('error'); }
    var requestId = $('approveStudentRequestId').value;
    var note = $('approveStudentRequestNote').value.trim();
    if (!requestId) return;
    var approvedReq = (studentRequests || []).find(function (r) { return r.id === requestId; });
    try {
      var res = await invokeStaffAction('approve_student_request', { request_id: requestId, admin_note: note });
      $('approveStudentRequestPanel').hidden = true;
      showToast('Student account created.');
      await loadStudentRequests();
      await loadApplications();
      var studentLoginEmail = res.login_email || (res.student_id ? String(res.student_id).toLowerCase() + '@students.anlo.invalid' : '');
      var studentLoginUrl = 'https://theodoreweto.github.io/student-portal/';
      var studentInfo = {
        studentName: (approvedReq && approvedReq.full_name) || '',
        studentId: res.student_id || '',
        loginEmail: studentLoginEmail,
        password: res.temporary_password || '',
        loginUrl: studentLoginUrl,
        parentAccess: res.parent_access,
      };
      pendingStudentNotice = studentNoticeText(studentInfo);
      if ($('credentialStudentName')) $('credentialStudentName').value = studentInfo.studentName;
      $('credentialStudentId').value = studentInfo.studentId;
      if ($('credentialStudentEmail')) $('credentialStudentEmail').value = studentLoginEmail;
      $('credentialTemporaryPassword').value = studentInfo.password;
      if ($('credentialStudentUrl')) $('credentialStudentUrl').value = studentLoginUrl;
      var parentWrap = $('credentialParentAccessWrap');
      if (parentWrap) parentWrap.hidden = !(res.parent_access && res.parent_access.issued);
      if (res.parent_access && res.parent_access.issued) {
        if ($('credentialParentEmail')) $('credentialParentEmail').value = res.parent_access.email || '';
        if ($('credentialParentPassword')) $('credentialParentPassword').value = res.parent_access.password || '';
        if ($('credentialParentUrl')) $('credentialParentUrl').value = res.parent_access.login_url || 'https://theodoreweto.github.io/student-portal/parent/';
      }
      var studentWa = $('whatsappStudentCredentialsLink');
      if (studentWa) {
        var studentDigits = String((approvedReq && (approvedReq.phone || approvedReq.guardian_phone)) || '').replace(/[^0-9]/g, '');
        if (studentDigits) {
          studentWa.href = 'https://wa.me/' + studentDigits + '?text=' + encodeURIComponent(pendingStudentNotice);
          studentWa.removeAttribute('aria-disabled'); studentWa.style.pointerEvents = ''; studentWa.style.opacity = ''; studentWa.title = '';
        } else {
          studentWa.removeAttribute('href'); studentWa.setAttribute('aria-disabled', 'true');
          studentWa.style.pointerEvents = 'none'; studentWa.style.opacity = '.5'; studentWa.title = 'No phone number on record';
        }
      }
      var studentMail = $('emailStudentCredentialsLink');
      if (studentMail) {
        studentMail.href = 'mailto:' + encodeURIComponent((approvedReq && (approvedReq.contact_email || approvedReq.guardian_email)) || '') +
          '?subject=' + encodeURIComponent('Anlo Technical Institute — Student Portal login') +
          '&body=' + encodeURIComponent(pendingStudentNotice);
      }
      var dlg = $('enrollmentCredentialsDialog');
      if (dlg && typeof dlg.showModal === 'function') dlg.showModal();
    } catch (err) {
      console.error(err);
      if (msg) { msg.textContent = err.message || 'Could not approve request.'; msg.classList.add('error'); }
    }
  }

  async function rejectStudentRequest() {
    var msg = $('approveStudentRequestMessage'); if (msg) { msg.textContent = ''; msg.classList.remove('error'); }
    var requestId = $('approveStudentRequestId').value;
    var note = $('approveStudentRequestNote').value.trim();
    if (!requestId) return;
    if (!note.trim()) { if (msg) { msg.textContent = 'Enter the rejection reason in the field above before rejecting.'; msg.classList.add('error'); } return; }
    try {
      await invokeStaffAction('reject_student_request', { request_id: requestId, admin_note: note.trim() });
      showToast('Student request rejected.');
      $('approveStudentRequestPanel').hidden = true;
      await loadStudentRequests();
    } catch (err) {
      console.error(err);
      if (msg) { msg.textContent = err.message || 'Could not reject request.'; msg.classList.add('error'); }
    }
  }

  async function fillHodDepartmentSelect(selected) {
    try {
      var depts = (departmentState.departments && departmentState.departments.length)
        ? departmentState.departments : ((await invokeStaffAction('list_departments', {})).departments || []);
      departmentState.departments = depts;
      var sel = $('hodDepartment');
      if (!sel) return;
      var prev = selected || sel.value || '';
      var activeDepts = depts.filter(function (d) { return d.is_active !== false; });
      var extra = prev && !activeDepts.some(function (d) { return d.name === prev; }) ? [{ name: prev }] : [];
      sel.innerHTML = '<option value="">Select a department</option>' + activeDepts.concat(extra).map(function (d) {
        return '<option value="' + escapeHtml(d.name) + '">' + escapeHtml(d.name) + '</option>';
      }).join('');
      if (prev) sel.value = prev;
    } catch (e) { console.error(e); }
  }

  async function loadStaff() {
    try {
      var res = await invokeStaffAction('list_staff', {});
      staffState.teachers = res.teachers || [];
      staffState.hods = res.hods || [];
      staffState.assignments = res.assignments || [];
      staffState.options = res.options || { classes:[], programmes:[], departments:[], semesters:[] };
      await fillHodDepartmentSelect();
      renderStaff();
      setMessage('hodMessage', '', false);
      setMessage('teachersMessage', '', false);
    } catch (e) { console.error(e); setMessage('hodMessage', e.message || 'Could not load staff accounts.', true); }
  }

  function renderStaff() {
    var hodBody = $('hodRows');
    var tBody = $('teacherRows');
    if (hodBody) {
      var hods = (staffState.hods || []).slice().sort(function(a,b){
        var ad = a.deleted_at ? 1 : 0, bd = b.deleted_at ? 1 : 0;
        if (ad !== bd) return ad - bd;
        return String(a.full_name||'').localeCompare(String(b.full_name||''));
      });
      if (!hods.length) { hodBody.innerHTML = '<tr><td colspan="5" class="muted">No HOD accounts yet.</td></tr>'; }
      else {
        hodBody.innerHTML = hods.map(function(h){
          var deleted = !!h.deleted_at;
          var active = !deleted && h.is_active !== false && h.status !== 'inactive';
          var status = deleted ? '<span class="badge rejected">Deleted</span>' : (active ? '<span class="badge approved">Active</span>' : '<span class="badge rejected">Inactive</span>');
          var actions = '<button class="button button-outline btn-sm" data-staff-profile="hod|'+escapeHtml(h.user_id)+'">Profile</button> ' + (deleted
            ? '<button class="button button-outline btn-sm" data-hod-restore="'+escapeHtml(h.user_id)+'">Restore</button>'
            : '<button class="button button-outline btn-sm" data-hod-edit="'+escapeHtml(h.user_id)+'">Edit</button> ' +
              '<button class="button button-outline btn-sm" data-hod-toggle="'+escapeHtml(h.user_id)+'" data-active="'+(active?'1':'0')+'">'+(active?'Deactivate':'Activate')+'</button> ' +
              '<button class="button button-outline btn-sm danger" data-hod-delete="'+escapeHtml(h.user_id)+'">Delete</button>');
          var name = escapeHtml(h.full_name) + (deleted && h.deleted_at ? '<div class="muted" style="font-size:11px;">Deleted '+escapeHtml(new Date(h.deleted_at).toLocaleString())+'</div>' : '');
          return '<tr'+(deleted?' style="opacity:.72;"':'')+'><td>'+name+'</td><td>'+escapeHtml(h.email||'—')+'</td><td>'+escapeHtml(h.department||'—')+'</td><td>'+status+'</td><td style="white-space:nowrap;">'+actions+'</td></tr>';
        }).join('');
        hodBody.querySelectorAll('[data-hod-edit]').forEach(function(btn){
          btn.addEventListener('click', function(){
            var hod = staffState.hods.find(function(x){ return x.user_id === btn.getAttribute('data-hod-edit'); });
            if (hod) openHodForm('edit', hod);
          });
        });
        hodBody.querySelectorAll('[data-hod-toggle]').forEach(function(btn){
          btn.addEventListener('click', async function(){
            btn.disabled=true;
            try {
              await invokeStaffAction('set_hod_status', { user_id: btn.getAttribute('data-hod-toggle'), is_active: btn.getAttribute('data-active') !== '1' });
              await loadStaff(); showToast('HOD status updated.');
            } catch(e){ console.error(e); showToast(e.message || 'Could not update HOD.'); btn.disabled=false; }
          });
        });
        hodBody.querySelectorAll('[data-hod-delete]').forEach(function(btn){
          btn.addEventListener('click', async function(){
            var hod = staffState.hods.find(function(x){ return x.user_id === btn.getAttribute('data-hod-delete'); });
            var label = hod ? (hod.full_name || 'this HOD') : 'this HOD';
            if (!window.confirm('Delete HOD account for ' + label + '? You can restore it later from this list.')) return;
            btn.disabled=true;
            try {
              await invokeStaffAction('delete_hod_account', { user_id: btn.getAttribute('data-hod-delete') });
              await loadStaff(); showToast('HOD account deleted. You can restore it from this list.');
            } catch(e){ console.error(e); showToast(e.message || 'Could not delete HOD.'); btn.disabled=false; }
          });
        });
        hodBody.querySelectorAll('[data-hod-restore]').forEach(function(btn){
          btn.addEventListener('click', async function(){
            btn.disabled=true;
            try {
              await invokeStaffAction('restore_hod_account', { user_id: btn.getAttribute('data-hod-restore') });
              await loadStaff(); showToast('HOD account restored.');
            } catch(e){ console.error(e); showToast(e.message || 'Could not restore HOD.'); btn.disabled=false; }
          });
        });
      }
    }
    if (tBody) {
      var activeCount = staffState.teachers.filter(function(t){ return t.is_active !== false && t.status !== 'inactive'; }).length;
      var tSummary = $('teacherAccountSummary');
      if (tSummary) tSummary.textContent = 'Active: ' + activeCount + ' · Inactive: ' + (staffState.teachers.length - activeCount);
      var tFilter = ($('teacherAccountStatusFilter') || {}).value || '';
      var tList = tFilter ? staffState.teachers.filter(function(t){
        var a = t.is_active !== false && t.status !== 'inactive';
        return (tFilter === 'active') === a;
      }) : staffState.teachers;
      if (!tList.length) { tBody.innerHTML = '<tr><td colspan="5" class="muted">No matching teacher accounts.</td></tr>'; }
      else {
        tBody.innerHTML = tList.map(function(tch){
          var deleted = !!tch.deleted_at;
          var active = !deleted && tch.is_active !== false && tch.status !== 'inactive';
          var status = deleted ? '<span class="badge rejected">Deleted</span>' : (active ? '<span class="badge approved">Active</span>' : '<span class="badge rejected">Inactive</span>');
          return '<tr'+(deleted?' style="opacity:.72;"':'')+'><td>'+escapeHtml(tch.full_name)+'</td><td>'+escapeHtml(tch.email||'—')+'</td><td>'+escapeHtml(tch.department||'—')+'</td><td>'+status+'</td><td style="white-space:nowrap;"><button class="button button-outline btn-sm" data-staff-profile="teacher|'+escapeHtml(tch.user_id)+'">Profile</button> <button class="button button-outline btn-sm" data-teacher-toggle="'+escapeHtml(tch.user_id)+'" data-active="'+(active?'1':'0')+'">'+(active?'Deactivate':(deleted?'Restore':'Activate'))+'</button></td></tr>';
        }).join('');
        tBody.querySelectorAll('[data-teacher-toggle]').forEach(function(btn){
          btn.addEventListener('click', async function(){
            btn.disabled=true;
            try {
              await invokeStaffAction('set_teacher_status', { user_id: btn.getAttribute('data-teacher-toggle'), is_active: btn.getAttribute('data-active') !== '1' });
              await loadStaff(); showToast('Teacher status updated.');
            } catch(e){ console.error(e); showToast(e.message || 'Could not update teacher.'); btn.disabled=false; }
          });
        });
      }
    }
    renderAssignments();
  }

  function renderAssignments() {
    var body = $('assignmentRows');
    if (!body) return;
    if (!staffState.assignments.length) { body.innerHTML = '<tr><td colspan="6" class="muted">No assignments yet.</td></tr>'; return; }
    var teacherName = {};
    staffState.teachers.forEach(function(t){ teacherName[t.user_id] = t.full_name; });
    body.innerHTML = staffState.assignments.map(function(a){
      var inactive = a.is_active === false;
      return '<tr><td>'+escapeHtml(teacherName[a.teacher_user_id] || a.teacher_user_id)+'</td><td>'+escapeHtml(a.class_name||'')+(a.programme?'<div class="muted" style="font-size:11px;">'+escapeHtml(a.programme)+'</div>':'')+'</td><td>'+escapeHtml(a.subject||'')+(a.academic_year?'<div class="muted" style="font-size:11px;">'+escapeHtml(a.academic_year)+'</div>':'')+'</td><td>'+escapeHtml(a.semester_name||'—')+'</td><td>'+escapeHtml(a.department||'—')+(inactive?' <span class="muted">(ended)</span>':'')+'</td><td>'+(inactive?'<span class="muted">Ended</span>':'<button class="button button-outline btn-sm" data-remove-assignment="'+escapeHtml(a.id)+'">End</button>')+'</td></tr>';
    }).join('');
    body.querySelectorAll('[data-remove-assignment]').forEach(function(btn){
      btn.addEventListener('click', async function(){
        if (!confirm('End this assignment? Current access will stop, but historical records will be kept.')) return;
        btn.disabled=true;
        try { await invokeStaffAction('end_teacher_assignment', { assignment_id: btn.getAttribute('data-remove-assignment') }); await loadStaff(); showToast('Assignment ended.'); }
        catch(e){ console.error(e); showToast(e.message || 'Could not end assignment.'); btn.disabled=false; }
      });
    });
  }

  function fillTeacherSelect() {
    var sel = $('assignTeacherSelect');
    if (!sel) return;
    sel.innerHTML = '<option value="">Select teacher</option>' + staffState.teachers.map(function(t){
      return '<option value="'+escapeHtml(t.user_id)+'">'+escapeHtml(t.full_name)+(t.department?' ('+escapeHtml(t.department)+')':'')+'</option>';
    }).join('');

    function fillDatalist(id, values) {
      var el = $(id); if (!el) return;
      el.innerHTML = (values || []).map(function(v){ return '<option value="'+escapeHtml(v)+'"></option>'; }).join('');
    }
    var opts = staffState.options || {};
    fillDatalist('assignDepartmentOptions', opts.departments || []);
    fillDatalist('assignClassOptions', opts.classes || []);
    fillDatalist('assignProgrammeOptions', opts.programmes || []);
    fillDatalist('assignSemesterOptions', (opts.semesters && opts.semesters.length ? opts.semesters : ['Semester 1','Semester 2']));
  }

  function openHodForm(mode, hod) {
    var panel = $('createHodPanel');
    var editId = $('hodEditUserId'); if (editId) editId.value = (mode === 'edit' && hod) ? (hod.user_id || '') : '';
    var title = $('hodFormTitle'); if (title) title.textContent = mode === 'edit' ? 'Edit HOD account' : 'Create HOD account';
    var submit = $('hodSubmitBtn'); if (submit) submit.textContent = mode === 'edit' ? 'Save changes' : 'Create HOD account';
    var cancel = $('cancelHodEditBtn'); if (cancel) cancel.hidden = mode !== 'edit';
    var pwd = $('hodPassword'); if (pwd) { pwd.required = mode !== 'edit'; pwd.value = ''; pwd.placeholder = mode === 'edit' ? 'Leave blank to keep current password' : ''; pwd.disabled = mode === 'edit'; }
    if ($('hodFullName')) $('hodFullName').value = hod && hod.full_name ? hod.full_name : '';
    if ($('hodStaffId')) $('hodStaffId').value = hod && hod.staff_id ? hod.staff_id : '';
    if ($('hodEmail')) $('hodEmail').value = hod && hod.email ? hod.email : '';
    if ($('hodPhone')) $('hodPhone').value = hod && hod.phone ? hod.phone : '';
    if ($('hodDepartment')) $('hodDepartment').value = hod && hod.department ? hod.department : '';
    if ($('hodStatus')) $('hodStatus').value = hod && hod.is_active === false ? 'inactive' : 'active';
    fillHodDepartmentSelect(hod && hod.department ? hod.department : '');
    if (panel && typeof panel.showModal === 'function') panel.showModal(); else if (panel) panel.hidden = false;
  }
  function resetHodForm() {
    var form = $('createHodForm'); if (form) form.reset();
    var editId = $('hodEditUserId'); if (editId) editId.value = '';
    var title = $('hodFormTitle'); if (title) title.textContent = 'Create HOD account';
    var submit = $('hodSubmitBtn'); if (submit) submit.textContent = 'Create HOD account';
    var cancel = $('cancelHodEditBtn'); if (cancel) cancel.hidden = true;
    var pwd = $('hodPassword'); if (pwd) { pwd.required = true; pwd.disabled = false; pwd.placeholder = ''; }
    var panel = $('createHodPanel'); if (panel && panel.open) panel.close();
  }

  async function handleCreateHod(e) {
    e.preventDefault();
    var btn = e.target.querySelector('button[type="submit"]');
    setMessage('createHodMessage','',false);
    if (btn) btn.disabled = true;
    try {
      var editId = $('hodEditUserId') ? $('hodEditUserId').value.trim() : '';
      var payload = {
        full_name: $('hodFullName').value.trim(),
        staff_id: $('hodStaffId').value.trim(),
        email: $('hodEmail').value.trim(),
        phone: ($('hodPhone') ? $('hodPhone').value.trim() : ''),
        department: $('hodDepartment').value.trim(),
        is_active: $('hodStatus') ? $('hodStatus').value !== 'inactive' : true
      };
      if (editId) {
        payload.user_id = editId;
        await invokeStaffAction('update_hod_account', payload);
        setMessage('createHodMessage','HOD account updated.',false);
        showToast('HOD account updated.');
      } else {
        payload.password = $('hodPassword').value;
        await invokeStaffAction('create_hod_account', payload);
        setMessage('createHodMessage','HOD account created.',false);
        showToast('HOD account created.');
      }
      resetHodForm();
      e.target.reset();
      await loadStaff();
    } catch(err) { console.error(err); setMessage('createHodMessage', err.message || 'Could not save HOD account.', true); }
    finally { if (btn) btn.disabled = false; }
  }

  function openTeacherForm(mode, teacher) {
    var panel = $('createTeacherPanel'); if (panel) panel.hidden = false;
    var editId = $('teacherEditUserId'); if (editId) editId.value = (mode === 'edit' && teacher) ? (teacher.user_id || '') : '';
    var title = $('teacherFormTitle'); if (title) title.textContent = mode === 'edit' ? 'Edit teacher account' : 'Create teacher account';
    var submit = $('teacherSubmitBtn'); if (submit) submit.textContent = mode === 'edit' ? 'Save teacher changes' : 'Create teacher account';
    var cancel = $('cancelTeacherEditBtn'); if (cancel) cancel.hidden = mode !== 'edit';
    var pwd = $('teacherPassword'); if (pwd) { pwd.required = mode !== 'edit'; pwd.value = ''; pwd.placeholder = mode === 'edit' ? 'Leave blank to keep current password (not changed here)' : ''; pwd.disabled = mode === 'edit'; }
    if ($('teacherFullName')) $('teacherFullName').value = teacher && teacher.full_name ? teacher.full_name : '';
    if ($('teacherStaffId')) $('teacherStaffId').value = teacher && teacher.staff_id ? teacher.staff_id : '';
    if ($('teacherEmail')) $('teacherEmail').value = teacher && teacher.email ? teacher.email : '';
    if ($('teacherPhone')) $('teacherPhone').value = teacher && teacher.phone ? teacher.phone : '';
    if ($('teacherDepartment')) $('teacherDepartment').value = teacher && teacher.department ? teacher.department : '';
    if ($('teacherStatus')) $('teacherStatus').value = teacher && teacher.is_active === false ? 'inactive' : 'active';
    if (panel) panel.scrollIntoView({behavior:'smooth',block:'start'});
  }
  function resetTeacherForm() {
    var form = $('createTeacherForm'); if (form) form.reset();
    var editId = $('teacherEditUserId'); if (editId) editId.value = '';
    var title = $('teacherFormTitle'); if (title) title.textContent = 'Create teacher account';
    var submit = $('teacherSubmitBtn'); if (submit) submit.textContent = 'Create teacher account';
    var cancel = $('cancelTeacherEditBtn'); if (cancel) cancel.hidden = true;
    var pwd = $('teacherPassword'); if (pwd) { pwd.required = true; pwd.disabled = false; pwd.placeholder = ''; }
  }

  async function handleCreateTeacher(e) {
    e.preventDefault();
    var btn = e.target.querySelector('button[type="submit"]');
    setMessage('createTeacherMessage','',false);
    if (btn) btn.disabled = true;
    try {
      var editId = $('teacherEditUserId') ? $('teacherEditUserId').value.trim() : '';
      var payload = {
        full_name: $('teacherFullName').value.trim(),
        staff_id: $('teacherStaffId').value.trim(),
        email: $('teacherEmail').value.trim(),
        phone: ($('teacherPhone') ? $('teacherPhone').value.trim() : ''),
        department: $('teacherDepartment').value.trim(),
        is_active: $('teacherStatus') ? $('teacherStatus').value !== 'inactive' : true
      };
      if (editId) {
        payload.user_id = editId;
        await invokeStaffAction('update_teacher_account', payload);
        setMessage('createTeacherMessage','Teacher account updated.',false);
        showToast('Teacher account updated.');
      } else {
        payload.password = $('teacherPassword').value;
        payload.assignments = [];
        await invokeStaffAction('create_teacher_account', payload);
        setMessage('createTeacherMessage','Teacher account created.',false);
        showToast('Teacher account created.');
      }
      resetTeacherForm();
      e.target.reset();
      var panel=$('createTeacherPanel'); if(panel) panel.hidden=true;
      await loadStaff();
    } catch(err) { console.error(err); setMessage('createTeacherMessage', err.message || 'Could not save teacher account.', true); }
    finally { if (btn) btn.disabled = false; }
  }

  async function handleAddAssignment(e) {
    e.preventDefault();
    var btn = e.target.querySelector('button[type="submit"]');
    setMessage('assignTeacherMessage','',false);
    if (btn) btn.disabled = true;
    try {
      await invokeStaffAction('add_teacher_assignment', {
        teacher_user_id: $('assignTeacherSelect').value,
        class_name: $('assignClassName').value.trim(),
        subject: $('assignSubject').value.trim(),
        semester_name: $('assignSemester').value.trim() || null,
        academic_year: $('assignAcademicYear') ? $('assignAcademicYear').value.trim() || null : null,
        department: $('assignDepartment').value.trim() || null,
        programme: $('assignProgramme') ? $('assignProgramme').value.trim() || null : null
      });
      $('assignClassName').value=''; $('assignSubject').value=''; $('assignSemester').value=''; $('assignDepartment').value='';
      if ($('assignAcademicYear')) $('assignAcademicYear').value=''; if ($('assignProgramme')) $('assignProgramme').value='';
      setMessage('assignTeacherMessage','Assignment added.',false);
      showToast('Assignment added.');
      await loadStaff();
    } catch(err) { console.error(err); setMessage('assignTeacherMessage', err.message || 'Could not add assignment.', true); }
    finally { if (btn) btn.disabled = false; }
  }






  // ---------- Admin portal: dashboard, HOD result workflow, notifications ----------
  var submissionState = { all: [], view: 'hod-submissions', filters: {}, mounted: {} };
  var pendingDecision = null;

  function updateSidebarBadges(stats) {
    [
      ['badgeTeacherApprovals', stats.pending_teacher_approvals],
      ['badgePendingSubmissions', stats.pending_hod_submissions],
      ['badgeNotifications', stats.unread_notifications]
    ].forEach(function (pair) {
      var el = $(pair[0]);
      if (!el) return;
      el.textContent = pair[1] > 0 ? String(pair[1]) : '';
      el.hidden = !(pair[1] > 0);
    });
  }

  async function loadDashboardStats() {
    try {
      var res = await invokeStaffAction('get_dashboard_stats', {});
      var st = res.stats || {};
      var cards = [
        ['Total HODs', st.total_hods, (st.active_hods || 0) + ' active', ''],
        ['Pending teacher approvals', st.pending_teacher_approvals, 'From HODs', 'is-attention'],
        ['Approved teachers', st.approved_teacher_requests, (st.active_teachers || 0) + ' active accounts', ''],
        ['Pending HOD submissions', st.pending_hod_submissions, 'Awaiting your review', 'is-attention'],
        ['Results under review', st.results_under_review, 'Submitted to admin', ''],
        ['Approved results', st.approved_results, 'Unpublished', ''],
        ['Rejected results', st.rejected_results, 'Returned with reason', ''],
        ['Published results', st.published_results, 'Visible to students', 'is-success']
      ];
      var grid = $('adminStatsGrid');
      if (grid) grid.innerHTML = cards.map(function (c) {
        return '<div class="admin-stat-card ' + c[3] + '"><span class="admin-stat-label">' + escapeHtml(c[0]) + '</span>' +
          '<span class="admin-stat-value">' + Number(c[1] || 0) + '</span>' +
          '<div class="muted" style="font-size:11px;">' + escapeHtml(c[2]) + '</div></div>';
      }).join('');
      var act = $('adminActivitiesList');
      if (act) {
        var items = res.activities || [];
        act.innerHTML = items.length ? items.map(function (a) {
          return '<div class="admin-activity-row"><strong>' + escapeHtml(a.title) + '</strong>' +
            '<div>' + escapeHtml(a.body || '') + '</div>' +
            '<div class="admin-activity-meta">' + escapeHtml(a.created_at ? new Date(a.created_at).toLocaleString() : '') +
            ' · <button type="button" class="button button-outline btn-sm" data-activity-go="' + escapeHtml(a.link_view || 'dashboard') + '">Open</button></div></div>';
        }).join('') : '<p class="muted">No recent activities yet.</p>';
      }
      updateSidebarBadges(st);
    } catch (e) {
      console.error(e);
      var grid = $('adminStatsGrid'); if (grid) grid.innerHTML = '<p class="message error">Could not load dashboard statistics: ' + escapeHtml(e.message || '') + '</p>';
    }
  }

  function submissionsForView(viewId) {
    var all = submissionState.all || [];
    if (viewId === 'hod-submissions') return all;
    if (viewId === 'pending-results') return all.filter(function (s) { return s.status === 'pending'; });
    if (viewId === 'approved-results') return all.filter(function (s) { return s.status === 'approved' && !s.published_at; });
    if (viewId === 'rejected-results') return all.filter(function (s) { return s.status === 'rejected'; });
    if (viewId === 'published-results') return all.filter(function (s) { return !!s.published_at; });
    return all;
  }

  function uniqueValues(items, key) {
    return [...new Set(items.map(function (i) { return String(i[key] || '').trim(); }).filter(Boolean))].sort(function (a, b) { return a.localeCompare(b); });
  }

  function mountSubmissionsView(viewId) {
    var host = document.querySelector('[data-submissions-view="' + viewId + '"]');
    if (!host || submissionState.mounted[viewId]) return;
    submissionState.mounted[viewId] = true;
    host.innerHTML =
      '<section class="card">' +
        '<div class="card-header"><div><h2>Result submissions</h2><p class="muted">Review HOD-approved scores and authorize decisions. Administrator never edits student scores.</p></div>' +
          '</div>' +
        '<div class="admin-filter-bar">' +
          '<label>Department<select data-sub-filter="hod_department"><option value="">All departments</option></select></label>' +
          '<label>Class<select data-sub-filter="class_name"><option value="">All classes</option></select></label>' +
          '<label>Subject<select data-sub-filter="subject"><option value="">All subjects</option></select></label>' +
          '<label>Academic year<select data-sub-filter="academic_year"><option value="">All years</option></select></label>' +
          '<label>Semester<select data-sub-filter="semester_name"><option value="">All semesters</option></select></label>' +
          '<button type="button" class="button button-outline" data-sub-clear>Clear filters</button>' +
        '</div>' +
        '<p class="muted" data-sub-summary style="margin:0 0 10px;font-size:13px;"></p>' +
        '<div class="table-wrap"><table>' +
          '<thead><tr><th>Submitted</th><th>Department / HOD</th><th>Class · Subject · Semester</th><th>Students</th><th>Decision status</th><th>Publication</th><th>Action</th></tr></thead>' +
          '<tbody data-sub-rows><tr><td colspan="7" class="muted">Loading submissions…</td></tr></tbody>' +
        '</table></div>' +
      '</section>';
    host.querySelectorAll('[data-sub-filter]').forEach(function (sel) {
      sel.addEventListener('change', function () {
        submissionState.filters[sel.getAttribute('data-sub-filter')] = sel.value || '';
        renderSubmissionsView(viewId);
      });
    });
    var clear = host.querySelector('[data-sub-clear]');
    if (clear) clear.addEventListener('click', function () {
      submissionState.filters = {};
      host.querySelectorAll('[data-sub-filter]').forEach(function (sel) { sel.value = ''; });
      renderSubmissionsView(viewId);
    });
  }

  function populateSubmissionFilters() {
    var rows = submissionState.all || [];
    var map = {
      hod_department: 'Department', class_name: 'Class', subject: 'Subject',
      academic_year: 'Academic year', semester_name: 'Semester'
    };
    document.querySelectorAll('[data-submissions-view]').forEach(function (host) {
      Object.keys(map).forEach(function (key) {
        var sel = host.querySelector('[data-sub-filter="' + key + '"]');
        if (!sel) return;
        var prev = submissionState.filters[key] || '';
        sel.innerHTML = '<option value="">All ' + map[key].toLowerCase() + 's</option>' +
          uniqueValues(rows, key).map(function (v) { return '<option value="' + escapeHtml(v) + '">' + escapeHtml(v) + '</option>'; }).join('');
        if (prev) sel.value = prev;
      });
    });
  }

  function renderSubmissionsView(viewId) {
    var host = document.querySelector('[data-submissions-view="' + viewId + '"]');
    if (!host) return;
    var body = host.querySelector('[data-sub-rows]');
    var summary = host.querySelector('[data-sub-summary]');
    if (!body) return;
    var rows = submissionsForView(viewId).filter(function (s) {
      return Object.keys(submissionState.filters).every(function (k) {
        return !submissionState.filters[k] || String(s[k] || '') === submissionState.filters[k];
      });
    });
    if (summary) summary.textContent = rows.length + ' submission(s) in this view.';
    if (!rows.length) { body.innerHTML = '<tr><td colspan="7" class="muted">No matching result submissions.</td></tr>'; return; }
    body.innerHTML = rows.map(function (s) {
      var isPublished = s.status === 'published' || !!s.published_at;
      var statusClass = isPublished ? 'approved' : (s.status === 'approved' ? 'approved' : (s.status === 'rejected' ? 'rejected' : 'pending'));
      var statusLabel = isPublished ? 'Published' : (s.status === 'approved' ? 'Approved by admin' : (s.status === 'rejected' ? 'Rejected' : 'Pending approval'));
      var pub = s.published_at ? '<span class="badge approved">Published ' + escapeHtml(new Date(s.published_at).toLocaleDateString()) + '</span>'
        : (s.status === 'approved' ? '<span class="muted">Not published</span>' : '<span class="muted">—</span>');
      var actions = '<button class="button button-outline btn-sm" data-sub-view="' + escapeHtml(s.id) + '">View scores</button>';
      if (s.status === 'pending') {
        actions += ' <button class="button button-primary btn-sm" data-sub-approve="' + escapeHtml(s.id) + '">Approve</button>' +
          ' <button class="button button-outline btn-sm" data-sub-reject="' + escapeHtml(s.id) + '">Reject</button>';
      } else if (s.status === 'approved' && !s.published_at) {
        actions += ' <button class="button button-primary btn-sm" data-sub-publish="' + escapeHtml(s.id) + '">Authorize publication</button>';
      }
      var reason = (s.status === 'rejected' && s.review_comment) ? '<div class="muted" style="font-size:12px;">Reason: ' + escapeHtml(s.review_comment) + '</div>' : '';
      return '<tr>' +
        '<td>' + escapeHtml(s.created_at ? new Date(s.created_at).toLocaleString() : '—') + '</td>' +
        '<td>' + escapeHtml(s.hod_department || '—') + '<div class="muted" style="font-size:12px;">' + escapeHtml(s.hod_name || 'HOD') + '</div></td>' +
        '<td><strong>' + escapeHtml(s.class_name || '') + '</strong> · ' + escapeHtml(s.subject || '') +
          '<div class="muted" style="font-size:12px;">' + escapeHtml(s.semester_name || '') + (s.academic_year ? ' · ' + escapeHtml(s.academic_year) : '') + '</div></td>' +
        '<td>' + Number(s.grade_count || 0) + '</td>' +
        '<td><span class="badge ' + statusClass + '">' + escapeHtml(statusLabel) + '</span>' + reason + '</td>' +
        '<td>' + pub + '</td>' +
        '<td style="white-space:nowrap;">' + actions + '</td>' +
      '</tr>';
    }).join('');
  }

  async function loadResultBatches() {
    var body = $('resultBatchesRows'); if (!body) return;
    setMessage('resultBatchesMessage','Loading batches…',false);
    try {
      var res = await invokeStaffAction('list_result_batches', {});
      var rows = res.batches || [];
      if (!rows.length) { body.innerHTML = '<tr><td colspan="7" class="muted">No Excel upload batches found.</td></tr>'; setMessage('resultBatchesMessage','',false); return; }
      body.innerHTML = rows.map(function(b){
        var when = b.submitted_to_hod_at || b.created_at || b.updated_at;
        var sum = b.summary_json || {};
        var summary = 'Rows '+(b.valid_row_count||0)+'/'+(b.row_count||0)+(b.error_count?(', errors '+b.error_count):'') + (sum.present_count!=null ? (' · P:'+(sum.present_count||0)+' A:'+(sum.absent_count||0)+' E:'+(sum.excused_count||0)+' N:'+(sum.pending_count||0)) : '');
        var comment = b.admin_comment || b.hod_comment || '—';
        var status = String(b.status||'');
        var actions = '';
        if (status === 'HOD Approved' || status === 'Returned by Administrator') actions += '<button class="button button-outline btn-sm" data-admin-batch="approve" data-batch-id="'+escapeHtml(b.id)+'">Approve</button> ';
        if (status === 'Admin Approved' || status === 'HOD Approved') actions += '<button class="button button-primary btn-sm" data-admin-batch="publish" data-batch-id="'+escapeHtml(b.id)+'">Publish</button> ';
        if (status !== 'Published') actions += '<button class="button button-outline btn-sm" data-admin-batch="return" data-batch-id="'+escapeHtml(b.id)+'">Return</button>';
        if (!actions) actions = '<span class="muted">Published</span>';
        return '<tr><td>'+escapeHtml(when?new Date(when).toLocaleString():'—')+'</td><td>'+escapeHtml((b.department||'')+' / '+(b.class_name||'')+' / '+(b.subject||'')+' / '+(b.semester_name||''))+'</td><td>'+escapeHtml(b.file_name||'—')+'</td><td><span class="badge '+(status==='Published'?'approved':(status.indexOf('Returned')>=0?'rejected':'pending'))+'">'+escapeHtml(status||'—')+'</span></td><td>'+escapeHtml(summary)+'</td><td>'+escapeHtml(comment)+'</td><td style="white-space:nowrap;">'+actions+'</td></tr>';
      }).join('');
      setMessage('resultBatchesMessage', rows.length + ' batch(es).', false);
    } catch (e) { console.error(e); body.innerHTML = '<tr><td colspan="7" class="message error">Could not load batches.</td></tr>'; setMessage('resultBatchesMessage', e.message || 'Could not load batches.', true); }
  }

  async function adminReviewBatch(batchId, decision) {
    var comment = '';
    if (decision === 'return') {
      comment = window.prompt('Reason for returning this batch (required):', '') || '';
      if (!comment.trim()) { showToast('Return reason is required.'); return; }
    } else if (decision === 'publish') {
      if (!window.confirm('Publish this approved batch? Only published results become visible to students/parents.')) return;
    } else {
      if (!window.confirm('Approve this batch for publication?')) return;
    }
    try {
      await invokeStaffAction('admin_review_result_batch', { batch_id: batchId, decision: decision, comment: comment.trim() || undefined });
      showToast(decision === 'publish' ? 'Batch published.' : (decision === 'approve' ? 'Batch approved.' : 'Batch returned.'));
      await loadResultBatches();
      await loadSubmissions();
    } catch (e) { console.error(e); showToast(e.message || 'Could not update batch.'); }
  }

  async function loadResultSettings() {
    try {
      var res = await invokeStaffAction('get_result_settings', {});
      var s = res.setting || { assessment_max: 30, examination_max: 70 };
      if ($('settingAssessmentMax')) $('settingAssessmentMax').value = s.assessment_max;
      if ($('settingExaminationMax')) $('settingExaminationMax').value = s.examination_max;
      var bands = res.bands || [];
      var body = $('resultBandsRows');
      if (body) body.innerHTML = bands.map(function(b, idx){
        return '<tr><td><input data-band="grade_code" data-idx="'+idx+'" value="'+escapeHtml(b.grade_code||'')+'" style="width:70px;"></td><td><input data-band="min_score" data-idx="'+idx+'" type="number" value="'+escapeHtml(String(b.min_score))+'" style="width:80px;"></td><td><input data-band="max_score" data-idx="'+idx+'" type="number" value="'+escapeHtml(String(b.max_score))+'" style="width:80px;"></td><td><input data-band="remark" data-idx="'+idx+'" value="'+escapeHtml(b.remark||'')+'" style="width:160px;"></td></tr>';
      }).join('') || '<tr><td colspan="4" class="muted">No bands configured.</td></tr>';
      window.__resultBands = bands;
    } catch (e) { console.error(e); setMessage('resultSettingsMessage', e.message || 'Could not load result settings.', true); }
  }

  async function saveResultSettings() {
    var assessmentMax = Number(($('settingAssessmentMax')||{}).value);
    var examinationMax = Number(($('settingExaminationMax')||{}).value);
    var bands = [];
    var rows = document.querySelectorAll('#resultBandsRows tr');
    rows.forEach(function(row){
      var g = row.querySelector('[data-band="grade_code"]');
      if (!g) return;
      var idx = g.getAttribute('data-idx');
      bands.push({
        grade_code: (row.querySelector('[data-band="grade_code"][data-idx="'+idx+'"]')||{}).value || '',
        min_score: Number((row.querySelector('[data-band="min_score"][data-idx="'+idx+'"]')||{}).value),
        max_score: Number((row.querySelector('[data-band="max_score"][data-idx="'+idx+'"]')||{}).value),
        remark: (row.querySelector('[data-band="remark"][data-idx="'+idx+'"]')||{}).value || ''
      });
    });
    setMessage('resultSettingsMessage','Saving settings…',false);
    try {
      await invokeStaffAction('save_result_settings', { assessment_max: assessmentMax, examination_max: examinationMax, bands: bands });
      setMessage('resultSettingsMessage','Result settings saved. New calculations will use these settings.',false);
      await loadResultSettings();
    } catch (e) { console.error(e); setMessage('resultSettingsMessage', e.message || 'Could not save settings.', true); }
  }

  async function loadSubmissions() {
    try {
      var res = await invokeStaffAction('list_result_submissions', {});
      submissionState.all = res.submissions || [];
      populateSubmissionFilters();
      ['hod-submissions', 'pending-results', 'approved-results', 'rejected-results', 'published-results'].forEach(renderSubmissionsView);
      loadDashboardStats();
    } catch (e) {
      console.error(e);
      document.querySelectorAll('[data-sub-rows]').forEach(function (b) { b.innerHTML = '<tr><td colspan="7" class="message error">Could not load result submissions.</td></tr>'; });
      showToast(e.message || 'Could not load result submissions.');
    }
  }

  async function openSubmissionReview(submissionId) {
    try {
      var res = await invokeStaffAction('get_result_submission', { submission_id: submissionId });
      var sub = res.submission || {};
      var items = res.items || [];
      var history = res.history || [];
      var details = $('submissionReviewDetails');
      if (!details) return;
      details.innerHTML =
        '<div class="eyebrow">Administrator score review (read-only)</div>' +
        '<h2>' + escapeHtml(sub.class_name || '') + ' · ' + escapeHtml(sub.subject || '') + ' · ' + escapeHtml(sub.semester_name || '') + '</h2>' +
        '<p class="muted">' + escapeHtml(sub.hod_department || '') + ' · Submitted by ' + escapeHtml(sub.hod_name || 'HOD') +
          ' on ' + escapeHtml(sub.created_at ? new Date(sub.created_at).toLocaleString() : '—') +
          (sub.academic_year ? ' · ' + escapeHtml(sub.academic_year) : '') + '</p>' +
        '<div class="table-wrap"><table><thead><tr><th>Student ID</th><th>Student</th><th>Class score (30)</th><th>Exam score (70)</th><th>Total</th></tr></thead><tbody>' +
          (items.length ? items.map(function (i) {
            return '<tr><td>' + escapeHtml(i.student_id || '—') + '</td><td>' + escapeHtml(i.student_name || '') + '</td>' +
              '<td>' + escapeHtml(i.assessment_score == null ? '—' : String(i.assessment_score)) + '</td>' +
              '<td>' + escapeHtml(i.examination_score == null ? '—' : String(i.examination_score)) + '</td>' +
              '<td><strong>' + escapeHtml(i.score == null ? '—' : String(i.score)) + '</strong></td></tr>';
          }).join('') : '<tr><td colspan="5" class="muted">No score rows recorded.</td></tr>') +
        '</tbody></table></div>' +
        '<h3 style="margin:18px 0 8px;font-size:15px;">Approval history</h3>' +
        (history.length ? history.map(function (h) {
          return '<div class="admin-activity-row"><strong>' + escapeHtml(h.action.replace(/_/g, ' ')) + '</strong> · ' +
            escapeHtml(h.actor_role || '') + ' · ' + escapeHtml(h.created_at ? new Date(h.created_at).toLocaleString() : '') +
            (h.comment ? '<div>' + escapeHtml(h.comment) + '</div>' : '') + '</div>';
        }).join('') : '<p class="muted">No decisions recorded yet.</p>');
      var dlg = $('submissionReviewDialog');
      if (dlg && typeof dlg.showModal === 'function') dlg.showModal();
    } catch (e) { showToast(e.message || 'Could not load submission scores.'); }
  }

  function openSubmissionDecision(action, submissionId) {
    pendingDecision = { action: action, submission_id: submissionId };
    var titles = {
      approve_result_submission: ['Approve results', 'Approve these HOD-submitted results? They will stay unpublished until you authorize publication.', false],
      reject_result_submission: ['Reject results', 'Reject these results and return them to the HOD? A reason is mandatory and will be sent to the HOD.', true],
      publish_result_submission: ['Authorize publication', 'Officially publish these approved results? Students and parents will be able to see them.', false]
    };
    var cfg = titles[action] || ['Confirm', 'Confirm this action.', false];
    var eyebrow = $('submissionDecisionEyebrow'); if (eyebrow) eyebrow.textContent = 'Result decision';
    var title = $('submissionDecisionTitle'); if (title) title.textContent = cfg[0];
    var text = $('submissionDecisionText'); if (text) text.textContent = cfg[1];
    var comment = $('submissionDecisionComment'); if (comment) { comment.value = ''; comment.required = !!cfg[2]; }
    var err = $('submissionDecisionError'); if (err) err.textContent = '';
    var confirmBtn = $('confirmSubmissionDecisionBtn');
    if (confirmBtn) confirmBtn.textContent = cfg[0];
    var wrap = $('submissionDecisionCommentWrap'); if (wrap) wrap.hidden = false;
    var dlg = $('submissionDecisionDialog');
    if (dlg && typeof dlg.showModal === 'function') dlg.showModal();
  }

  async function confirmSubmissionDecision() {
    if (!pendingDecision) return;
    var comment = (($('submissionDecisionComment') || {}).value || '').trim();
    var err = $('submissionDecisionError');
    if (pendingDecision.action === 'reject_result_submission' && !comment) {
      if (err) err.textContent = 'A rejection reason is required.';
      return;
    }
    var btn = $('confirmSubmissionDecisionBtn'); if (btn) btn.disabled = true;
    try {
      await invokeStaffAction(pendingDecision.action, { submission_id: pendingDecision.submission_id, comment: comment || undefined });
      var dlg = $('submissionDecisionDialog'); if (dlg) dlg.close();
      showToast('Result decision saved.');
      await loadSubmissions();
      loadApprovalHistory();
      loadAdminNotifications();
    } catch (e) {
      console.error(e);
      if (err) err.textContent = e.message || 'Could not save decision.';
    } finally { if (btn) btn.disabled = false; pendingDecision = null; }
  }

  async function loadApprovalHistory() {
    try {
      var res = await invokeStaffAction('list_result_approval_history', {});
      var body = $('approvalHistoryRows');
      if (!body) return;
      var history = res.history || [];
      if (!history.length) { body.innerHTML = '<tr><td colspan="6" class="muted">No approval records yet.</td></tr>'; return; }
      body.innerHTML = history.map(function (h) {
        var sub = h.submission || {};
        var label = h.action === 'submitted' ? 'HOD submitted' :
          h.action === 'admin_approved' ? 'Admin approved' :
          h.action === 'admin_rejected' ? 'Admin rejected' : 'Published';
        var cls = h.action === 'admin_rejected' ? 'rejected' : (h.action === 'submitted' ? 'pending' : 'approved');
        return '<tr><td>' + escapeHtml(h.created_at ? new Date(h.created_at).toLocaleString() : '—') + '</td>' +
          '<td><span class="badge ' + cls + '">' + escapeHtml(label) + '</span></td>' +
          '<td>' + escapeHtml(sub.hod_department || '—') + '</td>' +
          '<td>' + escapeHtml([sub.class_name, sub.subject, sub.semester_name, sub.academic_year].filter(Boolean).join(' · ') || '—') + '</td>' +
          '<td>' + escapeHtml(h.actor_role || '—') + '</td>' +
          '<td>' + escapeHtml(h.comment || '—') + '</td></tr>';
      }).join('');
    } catch (e) {
      console.error(e);
      var body = $('approvalHistoryRows');
      if (body) body.innerHTML = '<tr><td colspan="6" class="message error">Could not load approval history.</td></tr>';
    }
  }

  async function loadAdminNotifications() {
    var list = $('adminNotificationsList');
    if (!list) return;
    try {
      var res = await invokeStaffAction('list_notifications', {});
      var items = res.notifications || [];
      if (!items.length) { list.innerHTML = '<p class="muted">No notifications yet.</p>'; return; }
      list.innerHTML = items.map(function (n) {
        return '<div class="admin-notif-row' + (n.is_read ? '' : ' is-unread') + '">' +
          '<div class="admin-notif-head"><strong>' + escapeHtml(n.title || '') + '</strong>' +
            '<span class="muted" style="font-size:12px;">' + escapeHtml(n.created_at ? new Date(n.created_at).toLocaleString() : '') + '</span></div>' +
          '<p style="margin:6px 0 4px;">' + escapeHtml(n.body || '') + '</p>' +
          '<div class="admin-notif-actions">' +
            (n.link_view && ADMIN_VIEW_META[n.link_view] ? '<button type="button" class="button button-outline btn-sm" data-notification-go="' + escapeHtml(n.link_view) + '">Open ' + escapeHtml(ADMIN_VIEW_META[n.link_view][0]) + '</button>' : '') +
            (n.is_read ? '' : '<button type="button" class="button button-outline btn-sm" data-notification-read="' + escapeHtml(n.id) + '">Mark read</button>') +
          '</div></div>';
      }).join('');
      var unread = items.filter(function (n) { return !n.is_read; }).length;
      var badge = $('badgeNotifications'); if (badge) { badge.textContent = unread ? String(unread) : ''; badge.hidden = !unread; }
    } catch (e) {
      console.error(e);
      list.innerHTML = '<p class="message error">Could not load notifications.</p>';
    }
  }

  function loadAccountSettings() {
    var info = $('accountSettingsInfo');
    if (info) info.textContent = 'Signed in as ' + (currentStaffEmail || 'administrator') +
      ' · Role: ' + (currentStaff && currentStaff.role ? currentStaff.role : 'admissions administrator');
  }

  async function changeAdminPassword(e) {
    e.preventDefault();
    var msg = $('accountSettingsMessage'); if (msg) { msg.textContent = ''; msg.classList.remove('error'); }
    var btn = e.target.querySelector('button[type="submit"]'); if (btn) btn.disabled = true;
    try {
      await invokeStaffAction('change_admin_password', {
        current_password: $('adminCurrentPassword').value,
        new_password: $('adminNewPassword').value
      });
      e.target.reset();
      if (msg) msg.textContent = 'Password updated.';
      showToast('Password updated.');
    } catch (err) {
      if (msg) { msg.textContent = err.message || 'Could not update password.'; msg.classList.add('error'); }
    } finally { if (btn) btn.disabled = false; }
  }


  document.querySelectorAll('dialog.edit-record-dialog').forEach(function (dlg) {
    dlg.addEventListener('click', function (ev) { if (ev.target === dlg && dlg.open) dlg.close(); });
  });
  document.addEventListener('DOMContentLoaded', function () {
    initPasswordToggles(document);
    $('loginForm').addEventListener('submit', signIn);
    $('logoutButton').addEventListener('click', signOut);
    var applicationForm = $('applicationForm');
    if (applicationForm) applicationForm.addEventListener('submit', createApplication);

    var hodForm = $('createHodForm'); if (hodForm) hodForm.addEventListener('submit', handleCreateHod);
    var openAddHodBtn = $('openAddHodBtn'); if (openAddHodBtn) openAddHodBtn.addEventListener('click', function(){ resetHodForm(); fillHodDepartmentSelect(); openHodForm('create', null); });
    var teacherRequestStatusFilter = $('teacherRequestStatusFilter'); if (teacherRequestStatusFilter) teacherRequestStatusFilter.addEventListener('change', renderTeacherRequests);
    var teacherAccountStatusFilter = $('teacherAccountStatusFilter'); if (teacherAccountStatusFilter) teacherAccountStatusFilter.addEventListener('change', renderStaff);
    var goToNotificationsBtn = $('goToNotificationsBtn'); if (goToNotificationsBtn) goToNotificationsBtn.addEventListener('click', function(){ setAdminView('notifications'); });
    var markAllNotificationsBtn = $('markAllNotificationsBtn'); if (markAllNotificationsBtn) markAllNotificationsBtn.addEventListener('click', async function(){ await invokeStaffAction('mark_all_notifications_read', {}); await loadAdminNotifications(); showToast('All notifications marked read.'); });
    var changeAdminPasswordForm = $('changeAdminPasswordForm'); if (changeAdminPasswordForm) changeAdminPasswordForm.addEventListener('submit', changeAdminPassword);
    var settingsSignOutBtn = $('settingsSignOutBtn'); if (settingsSignOutBtn) settingsSignOutBtn.addEventListener('click', signOut);
    var cancelSubmissionDecisionBtn = $('cancelSubmissionDecisionBtn'); if (cancelSubmissionDecisionBtn) cancelSubmissionDecisionBtn.addEventListener('click', function(){ $('submissionDecisionDialog').close(); });
    var confirmSubmissionDecisionBtn = $('confirmSubmissionDecisionBtn'); if (confirmSubmissionDecisionBtn) confirmSubmissionDecisionBtn.addEventListener('click', confirmSubmissionDecision);

    var teacherSelfRegStatusFilter = $('teacherSelfRegStatusFilter'); if (teacherSelfRegStatusFilter) teacherSelfRegStatusFilter.addEventListener('change', renderTeacherSelfRegistrations);
    var approveTeacherRequestForm = $('approveTeacherRequestForm'); if (approveTeacherRequestForm) approveTeacherRequestForm.addEventListener('submit', approveTeacherRequest);
    var rejectTeacherRequestBtn = $('rejectTeacherRequestBtn'); if (rejectTeacherRequestBtn) rejectTeacherRequestBtn.addEventListener('click', rejectTeacherRequest);
    var closeApproveTeacherRequestBtn = $('closeApproveTeacherRequestBtn'); if (closeApproveTeacherRequestBtn) closeApproveTeacherRequestBtn.addEventListener('click', function(){ $('approveTeacherRequestPanel').hidden = true; });
    var studentRequestDeptFilter = $('studentRequestDeptFilter');
    if (studentRequestDeptFilter) studentRequestDeptFilter.addEventListener('change', function(){ studentRequestFilters.department = studentRequestDeptFilter.value || ''; studentRequestFilters.class_name = ''; renderStudentRequests(); });
    var studentRequestClassFilter = $('studentRequestClassFilter');
    if (studentRequestClassFilter) studentRequestClassFilter.addEventListener('change', function(){ studentRequestFilters.class_name = studentRequestClassFilter.value || ''; renderStudentRequests(); });
    var studentRequestStatusFilter = $('studentRequestStatusFilter');
    if (studentRequestStatusFilter) studentRequestStatusFilter.addEventListener('change', function(){ studentRequestFilters.status = studentRequestStatusFilter.value || ''; renderStudentRequests(); });
    var approveStudentRequestForm = $('approveStudentRequestForm'); if (approveStudentRequestForm) approveStudentRequestForm.addEventListener('submit', approveStudentRequest);
    var rejectStudentRequestBtn = $('rejectStudentRequestBtn'); if (rejectStudentRequestBtn) rejectStudentRequestBtn.addEventListener('click', rejectStudentRequest);
    var closeApproveStudentRequestBtn = $('closeApproveStudentRequestBtn'); if (closeApproveStudentRequestBtn) closeApproveStudentRequestBtn.addEventListener('click', function(){ $('approveStudentRequestPanel').hidden = true; });
    document.addEventListener('click', function (e) {
      var staffProfileBtn = e.target.closest('[data-staff-profile]');
      if (staffProfileBtn) { openStaffProfile(staffProfileBtn.getAttribute('data-staff-profile')); return; }
      var closeStaffProfileBtn = e.target.closest('#closeStaffProfileBtn');
      if (closeStaffProfileBtn) { closeStaffProfile(); return; }
      var staffProfileModal = $('staffProfileModal');
      if (staffProfileModal && e.target === staffProfileModal) { closeStaffProfile(); return; }
      var approveBtn = e.target.closest('[data-approve-teacher-request]');
      if (approveBtn) { openApproveTeacherRequest(approveBtn.getAttribute('data-approve-teacher-request')); return; }
      var approveStudentBtn = e.target.closest('[data-approve-student-request]');
      if (approveStudentBtn) { openApproveStudentRequest(approveStudentBtn.getAttribute('data-approve-student-request')); return; }
      var activityGo = e.target.closest('[data-activity-go]');
      if (activityGo) { setAdminView(activityGo.getAttribute('data-activity-go')); return; }
      var viewScores = e.target.closest('[data-sub-view]');
      if (viewScores) { openSubmissionReview(viewScores.getAttribute('data-sub-view')); return; }
      var approveSub = e.target.closest('[data-sub-approve]');
      if (approveSub) { openSubmissionDecision('approve_result_submission', approveSub.getAttribute('data-sub-approve')); return; }
      var rejectSub = e.target.closest('[data-sub-reject]');
      if (rejectSub) { openSubmissionDecision('reject_result_submission', rejectSub.getAttribute('data-sub-reject')); return; }
      var publishSub = e.target.closest('[data-sub-publish]');
      if (publishSub) { openSubmissionDecision('publish_result_submission', publishSub.getAttribute('data-sub-publish')); return; }
      var notifGo = e.target.closest('[data-notification-go]');
      if (notifGo) { setAdminView(notifGo.getAttribute('data-notification-go')); return; }
      var notifRead = e.target.closest('[data-notification-read]');
      if (notifRead) { invokeStaffAction('mark_notification_read', { notification_id: notifRead.getAttribute('data-notification-read') }).then(loadAdminNotifications); return; }
    });
    var createDeptForm = $('createDepartmentForm'); if (createDeptForm) createDeptForm.addEventListener('submit', handleCreateDepartment);
    var addDeptSubjectForm = $('addDepartmentSubjectForm'); if (addDeptSubjectForm) addDeptSubjectForm.addEventListener('submit', handleAddDepartmentSubject);
    var selectedDepartmentSelect = $('selectedDepartmentSelect'); if (selectedDepartmentSelect) selectedDepartmentSelect.addEventListener('change', function(){ departmentState.selectedId = selectedDepartmentSelect.value || ''; });
    var editDeptForm = $('editDepartmentForm'); if (editDeptForm) editDeptForm.addEventListener('submit', handleEditDepartment);
    var closeEditDeptBtn = $('closeEditDepartmentBtn'); if (closeEditDeptBtn) closeEditDeptBtn.addEventListener('click', closeEditDepartmentPanel);
    var cancelEditDeptBtn = $('cancelEditDepartmentBtn'); if (cancelEditDeptBtn) cancelEditDeptBtn.addEventListener('click', closeEditDepartmentPanel);
    var editSubjectForm = $('editSubjectForm'); if (editSubjectForm) editSubjectForm.addEventListener('submit', handleEditSubject);
    var closeEditSubjectBtn = $('closeEditSubjectBtn'); if (closeEditSubjectBtn) closeEditSubjectBtn.addEventListener('click', closeEditSubjectPanel);
    var cancelEditSubjectBtn = $('cancelEditSubjectBtn'); if (cancelEditSubjectBtn) cancelEditSubjectBtn.addEventListener('click', closeEditSubjectPanel);
    var closeHodPanelBtn = $('closeHodPanelBtn'); if (closeHodPanelBtn) closeHodPanelBtn.addEventListener('click', resetHodForm);
    var cancelHodEditBtn = $('cancelHodEditBtn'); if (cancelHodEditBtn) cancelHodEditBtn.addEventListener('click', resetHodForm);
    var searchInput = $('searchInput');
    if (searchInput) searchInput.addEventListener('input', renderApplications);
    var statusFilter = $('statusFilter');
    if (statusFilter) statusFilter.addEventListener('change', renderApplications);
    var programmeFilter = $('programmeFilter');
    if (programmeFilter) programmeFilter.addEventListener('change', renderApplications);
    var clearBtn = $('clearFiltersButton');
    if (clearBtn) clearBtn.addEventListener('click', clearApplicationFilters);
    document.querySelectorAll('[data-admin-nav]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        setAdminView(btn.getAttribute('data-admin-nav'));
      });
    });
    document.querySelectorAll('[data-sidebar-group]').forEach(function (group) {
      var toggle = group.querySelector('.sidebar-group-toggle');
      if (toggle) toggle.addEventListener('click', function () {
        var key = group.getAttribute('data-sidebar-group');
        collapsedSidebarGroups[key] = !collapsedSidebarGroups[key];
        applySidebarGroups();
        saveSidebarGroups();
      });
    });
    applySidebarGroups();
    var copyBtn = $('copyStudentCredentialsButton');
    if (copyBtn) copyBtn.addEventListener('click', copyCredentials);
    var printStudentBtn = $('printStudentCredentialsButton');
    if (printStudentBtn) printStudentBtn.addEventListener('click', function () { window.print(); });
    var credDialog = $('enrollmentCredentialsDialog');
    if (credDialog) credDialog.addEventListener('close', function () {
      $('credentialStudentId').value = '';
      $('credentialTemporaryPassword').value = '';
      if ($('credentialStudentName')) $('credentialStudentName').value = '';
      if ($('credentialStudentEmail')) $('credentialStudentEmail').value = '';
      if ($('credentialParentEmail')) $('credentialParentEmail').value = '';
      if ($('credentialParentPassword')) $('credentialParentPassword').value = '';
      if ($('credentialParentAccessWrap')) $('credentialParentAccessWrap').hidden = true;
      pendingStudentNotice = '';
    });
    var copyParentBtn = $('copyParentCredentialsButton');
    if (copyParentBtn) copyParentBtn.addEventListener('click', async function () {
      try {
        await navigator.clipboard.writeText(pendingParentNotice);
        showToast('Parent notice copied. Share it privately.');
      } catch (error) {
        showToast('Copy failed. Select and copy the notice manually.');
      }
    });
    var printParentBtn = $('printParentCredentialsButton');
    if (printParentBtn) printParentBtn.addEventListener('click', function () { window.print(); });
    var copyStudentAccessBtn = $('copyStudentAccessButton');
    if (copyStudentAccessBtn) copyStudentAccessBtn.addEventListener('click', async function () {
      try {
        await navigator.clipboard.writeText(pendingStudentAccessNotice);
        showToast('Student notice copied. Share it privately.');
      } catch (error) {
        showToast('Copy failed. Select and copy the notice manually.');
      }
    });
    var printStudentAccessBtn = $('printStudentAccessButton');
    if (printStudentAccessBtn) printStudentAccessBtn.addEventListener('click', function () { window.print(); });
    var resetStudentAccessBtn = $('resetStudentAccessButton');
    if (resetStudentAccessBtn) resetStudentAccessBtn.addEventListener('click', function () {
      if (activeStudentAccessApplication) issueStudentCredentials(activeStudentAccessApplication, true);
    });
    var studentCredDialog = $('studentCredentialDialog');
    if (studentCredDialog) studentCredDialog.addEventListener('close', function () {
      pendingStudentAccessNotice = '';
      if ($('studentCredentialPassword')) $('studentCredentialPassword').value = '';
      if ($('studentCredentialId')) $('studentCredentialId').value = '';
      if ($('studentCredentialStudent')) $('studentCredentialStudent').value = '';
      if ($('studentCredentialEmail')) $('studentCredentialEmail').value = '';
    });
    var cancelRemoveBtn = $('cancelRemoveStudentBtn');
    if (cancelRemoveBtn) cancelRemoveBtn.addEventListener('click', closeRemoveStudentConfirm);
    var confirmRemoveBtn = $('confirmRemoveStudentBtn');
    if (confirmRemoveBtn) confirmRemoveBtn.addEventListener('click', confirmRemoveStudentAction);
    var cancelDeleteAppBtn = $('cancelDeleteApplicationBtn');
    if (cancelDeleteAppBtn) cancelDeleteAppBtn.addEventListener('click', closeDeleteApplicationConfirm);
    var confirmDeleteAppBtn = $('confirmDeleteApplicationBtn');
    if (confirmDeleteAppBtn) confirmDeleteAppBtn.addEventListener('click', confirmDeleteApplicationAction);
    var cancelAdminReasonBtn = $('cancelAdminReasonBtn');
    if (cancelAdminReasonBtn) cancelAdminReasonBtn.addEventListener('click', closeAdminReasonDialog);
    var confirmAdminReasonBtn = $('confirmAdminReasonBtn');
    if (confirmAdminReasonBtn) confirmAdminReasonBtn.addEventListener('click', confirmAdminReason);
    document.querySelectorAll('dialog').forEach(function (dlg) {
      dlg.addEventListener('click', function (ev) {
        if (ev.target === dlg && dlg.open && typeof dlg.close === 'function') dlg.close();
      });
    });
    var cancelPermDelBtn = $('cancelPermanentDeleteStudentBtn');
    if (cancelPermDelBtn) cancelPermDelBtn.addEventListener('click', closePermanentDeleteStudentConfirm);
    var confirmPermDelBtn = $('confirmPermanentDeleteStudentBtn');
    if (confirmPermDelBtn) confirmPermDelBtn.addEventListener('click', confirmPermanentDeleteStudentAction);
    var sidebarToggle = $('sidebarToggle');
    if (sidebarToggle) sidebarToggle.addEventListener('click', function () {
      var sb = $('adminSidebar');
      if (sb && sb.classList.contains('is-open')) closeMobileSidebar(); else openMobileSidebar();
    });
    var backdrop = $('adminSidebarBackdrop');
    if (backdrop) backdrop.addEventListener('click', closeMobileSidebar);
    var delSearch = $('deletedStudentsSearch');
    if (delSearch) delSearch.addEventListener('input', renderDeletedStudentsList);
    setAdminView('dashboard');
    restoreSession();
  });
})();
