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
        btn.textContent = show ? 'Hide' : 'Show';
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
    $('loginPanel').hidden = true;
    $('dashboardPanel').hidden = false;
    $('staffIdentity').textContent = staff.role === 'principal' ? 'Principal' : 'Admissions staff';
    $('staffIdentity').hidden = false;
    var lo = $('logoutButton');
    if (lo) lo.hidden = false;
    var se = $('sidebarStaffEmail');
    if (se && client && client.auth && client.auth.getSession) {
      client.auth.getSession().then(function (r) {
        if (r && r.data && r.data.session && r.data.session.user) se.textContent = r.data.session.user.email || '';
        else se.textContent = '';
      }).catch(function () { se.textContent = ''; });
    }
    var toggle = $('sidebarToggle');
    if (toggle) toggle.hidden = false;
    loadApplications();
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

  async function copyCredentials() {
    var text = 'Student ID: ' + $('credentialStudentId').value +
      '\nTemporary password: ' + $('credentialTemporaryPassword').value;
    try {
      await navigator.clipboard.writeText(text);
      showToast('Credentials copied. Share them with the student privately.');
    } catch (error) {
      console.error('Could not copy student credentials', error);
      showToast('Copy failed. Select and copy the credentials manually.');
    }
  }

  function setAdminView(viewId) {
    var views = document.querySelectorAll('[data-admin-view]');
    views.forEach(function (v) {
      v.hidden = v.getAttribute('data-admin-view') !== viewId;
    });
    var links = document.querySelectorAll('[data-admin-nav]');
    links.forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-admin-nav') === viewId);
    });
    var title = $('adminViewTitle');
    var desc = $('adminViewDesc');
    if (viewId === 'applications') {
      if (title) title.textContent = 'Applications';
      if (desc) desc.textContent = 'Review applications, update status, and enroll accepted applicants.';
    } else if (viewId === 'deleted-students') {
      if (title) title.textContent = 'Deleted students';
      if (desc) desc.textContent = 'Restore students who were removed from the portal (same password is kept).';
      loadDeletedStudents();
    } else if (viewId === 'new-application') {
      if (title) title.textContent = 'New application';
      if (desc) desc.textContent = 'Record full application details. You can enroll from Applications after acceptance.';
      var first = document.querySelector('#applicationForm input[name="applicant_name"]');
      if (first) setTimeout(function () { try { first.focus(); } catch (e) {} }, 50);
    } else if (viewId === 'departments') {
      if (title) title.textContent = 'Departments / programmes';
      if (desc) desc.textContent = 'Create departments and add subjects/courses for each department.';
      loadDepartments();
    } else if (viewId === 'staff') {
      if (title) title.textContent = 'Staff management';
      if (desc) desc.textContent = 'Review HOD teacher requests and manage HOD/teacher accounts and assignments.';
      loadTeacherRequests();
      loadStudentRequests();
      loadStaff();
    } else if (viewId === 'data-manager') {
      if (title) title.textContent = 'Data & recycle bin';
      if (desc) desc.textContent = 'Edit or delete any record in your access, then recover or permanently delete items from the recycle bin.';
      if (window.ATI_DATA_MANAGER) {
        if (!window.__atiDataManager) {
          window.__atiDataManager = window.ATI_DATA_MANAGER.mount({
            container: $('atiDataManager'), client: client, onToast: showToast
          });
        } else {
          window.__atiDataManager.refresh();
        }
      }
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
      var subjHtml = subjects.length ? '<ul style="margin:8px 0 0;padding-left:18px;">' + subjects.map(function(s){
        var sActive = s.is_active !== false;
        return '<li style="margin:4px 0;">'+escapeHtml(s.subject_name)+' <span class="muted">(' + escapeHtml(s.subject_type||'core') + ')</span> '
          + (sActive ? '' : '<span class="muted">[inactive]</span> ')
          + '<button type="button" class="button button-outline btn-sm" data-subject-toggle="'+escapeHtml(s.id)+'" data-subject-active="'+(sActive?'1':'0')+'" style="padding:2px 6px;min-height:0;">'+(sActive?'Disable':'Enable')+'</button></li>';
      }).join('') + '</ul>' : '<p class="muted" style="margin:8px 0 0;">No subjects/courses added yet.</p>';
      return '<div class="card" style="padding:14px;margin-top:10px;border:1px solid #e5e7eb;box-shadow:none;">'
        + '<div style="display:flex;justify-content:space-between;gap:12px;align-items:flex-start;flex-wrap:wrap;">'
        + '<div><div style="font-weight:700;color:#172b4d;">'+escapeHtml(d.name) + (d.code ? ' <span class="muted">('+escapeHtml(d.code)+')</span>' : '') + '</div>'
        + (d.description ? '<div class="muted" style="margin-top:4px;">'+escapeHtml(d.description)+'</div>' : '')
        + '<div class="muted" style="margin-top:4px;">'+subjects.length+' subject(s)/course(s)</div></div>'
        + '<div style="display:flex;gap:8px;flex-wrap:wrap;">'
        + '<button type="button" class="button button-outline btn-sm" data-open-dept="'+escapeHtml(d.id)+'">Manage subjects</button>'
        + '<button type="button" class="button button-outline btn-sm" data-dept-toggle="'+escapeHtml(d.id)+'" data-dept-active="'+(active?'1':'0')+'">'+(active?'Deactivate':'Activate')+'</button>'
        + '</div></div>'
        + subjHtml + '</div>';
    }).join('');

    list.querySelectorAll('[data-open-dept]').forEach(function(btn){
      btn.addEventListener('click', function(){
        var id = btn.getAttribute('data-open-dept');
        departmentState.selectedId = id;
        if ($('selectedDepartmentSelect')) $('selectedDepartmentSelect').value = id;
        var form = $('addDepartmentSubjectForm'); if (form) form.scrollIntoView({behavior:'smooth', block:'start'});
      });
    });
    list.querySelectorAll('[data-dept-toggle]').forEach(function(btn){
      btn.addEventListener('click', async function(){
        btn.disabled = true;
        try { await invokeStaffAction('set_department_status', { department_id: btn.getAttribute('data-dept-toggle'), is_active: btn.getAttribute('data-dept-active') !== '1' }); await loadDepartments(); showToast('Department updated.'); }
        catch(e){ console.error(e); showToast(e.message || 'Could not update department.'); btn.disabled=false; }
      });
    });
    list.querySelectorAll('[data-subject-toggle]').forEach(function(btn){
      btn.addEventListener('click', async function(){
        btn.disabled = true;
        try { await invokeStaffAction('set_department_subject_status', { subject_id: btn.getAttribute('data-subject-toggle'), is_active: btn.getAttribute('data-subject-active') !== '1' }); await loadDepartments(); showToast('Subject updated.'); }
        catch(e){ console.error(e); showToast(e.message || 'Could not update subject.'); btn.disabled=false; }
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

  // ---- Staff management (HOD/Teacher accounts) ----
  var staffState = { teachers: [], hods: [], assignments: [], options: { classes:[], programmes:[], departments:[], terms:[] } };


  var teacherRequests = [];

  function renderTeacherRequests() {
    var body = $('teacherRequestRows');
    if (!body) return;
    if (!teacherRequests.length) { body.innerHTML = '<tr><td colspan="6" class="muted">No teacher requests yet.</td></tr>'; return; }
    body.innerHTML = teacherRequests.map(function(r){
      var status = String(r.status || 'pending').toLowerCase();
      var label = status === 'approved' ? 'Approved' : (status === 'rejected' ? 'Rejected' : 'Pending');
      var pill = '<span class="status status-' + (status==='approved'?'approved':(status==='rejected'?'rejected':'pending')) + '">' + escapeHtml(label) + '</span>';
      var assignment = [r.department || r.programme, r.class_name, r.subject, r.term_name, r.academic_year].filter(Boolean).join(' · ');
      var actions = status === 'pending'
        ? '<button class="button button-outline" type="button" data-approve-teacher-request="' + escapeHtml(r.id) + '">Review / approve</button>'
        : '<span class="muted">—</span>';
      return '<tr>' +
        '<td>' + escapeHtml(r.full_name || '') + (r.staff_id ? '<div class="muted" style="font-size:12px;">' + escapeHtml(r.staff_id) + '</div>' : '') + '</td>' +
        '<td>' + escapeHtml(r.email || '') + '</td>' +
        '<td>' + escapeHtml(assignment || '—') + '</td>' +
        '<td>' + escapeHtml(r.hod_department || '—') + '</td>' +
        '<td>' + pill + '</td>' +
        '<td>' + actions + '</td>' +
      '</tr>';
    }).join('');
  }

  async function loadTeacherRequests() {
    try {
      var res = await invokeStaffAction('list_teacher_requests', {});
      teacherRequests = res.requests || [];
      renderTeacherRequests();
    } catch (e) {
      console.error(e);
      var body = $('teacherRequestRows');
      if (body) body.innerHTML = '<tr><td colspan="6" class="muted">Could not load teacher requests.</td></tr>';
      var msg = $('teacherRequestAdminMessage'); if (msg) { msg.textContent = e.message || 'Could not load teacher requests.'; msg.classList.add('error'); }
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
    try {
      await invokeStaffAction('reject_teacher_request', { request_id: requestId, admin_note: note });
      showToast('Teacher request rejected.');
      $('approveTeacherRequestPanel').hidden = true;
      await loadTeacherRequests();
    } catch (err) {
      console.error(err);
      if (msg) { msg.textContent = err.message || 'Could not reject request.'; msg.classList.add('error'); }
    }
  }
  var studentRequests = [];

  function renderStudentRequests() {
    var body = $('studentRequestRows');
    if (!body) return;
    if (!studentRequests.length) { body.innerHTML = '<tr><td colspan="6" class="muted">No student requests yet.</td></tr>'; return; }
    body.innerHTML = studentRequests.map(function(r){
      var status = String(r.status || 'pending').toLowerCase();
      var label = status === 'approved' ? 'Approved' : (status === 'rejected' ? 'Rejected' : 'Pending');
      var pill = '<span class="status status-' + (status==='approved'?'approved':(status==='rejected'?'rejected':'pending')) + '">' + escapeHtml(label) + '</span>';
      var course = [r.department || r.programme, r.class_name, r.house].filter(Boolean).join(' · ');
      var actions = status === 'pending'
        ? '<button class="button button-outline" type="button" data-approve-student-request="' + escapeHtml(r.id) + '">Review / approve</button>'
        : '<span class="muted">—</span>';
      return '<tr>' +
        '<td>' + escapeHtml(r.full_name || '') + '</td>' +
        '<td>' + escapeHtml(course || '—') + '</td>' +
        '<td>' + escapeHtml(r.hod_department || '—') + '</td>' +
        '<td>' + pill + '</td>' +
        '<td>' + escapeHtml(r.approved_student_id || '—') + '</td>' +
        '<td>' + actions + '</td>' +
      '</tr>';
    }).join('');
  }

  async function loadStudentRequests() {
    try {
      var res = await invokeStaffAction('list_student_requests', {});
      studentRequests = res.requests || [];
      renderStudentRequests();
    } catch (e) {
      console.error(e);
      var body = $('studentRequestRows');
      if (body) body.innerHTML = '<tr><td colspan="6" class="muted">Could not load student requests.</td></tr>';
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
    try {
      var res = await invokeStaffAction('approve_student_request', { request_id: requestId, admin_note: note });
      $('approveStudentRequestPanel').hidden = true;
      showToast('Student account created.');
      await loadStudentRequests();
      await loadApplications();
      $('credentialStudentId').value = res.student_id || '';
      $('credentialTemporaryPassword').value = res.temporary_password || '';
      var dlg = $('enrollmentCredentialsDialog'); if (dlg && typeof dlg.showModal === 'function') dlg.showModal();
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
    try {
      await invokeStaffAction('reject_student_request', { request_id: requestId, admin_note: note });
      showToast('Student request rejected.');
      $('approveStudentRequestPanel').hidden = true;
      await loadStudentRequests();
    } catch (err) {
      console.error(err);
      if (msg) { msg.textContent = err.message || 'Could not reject request.'; msg.classList.add('error'); }
    }
  }

  async function loadStaff() {
    try {
      var res = await invokeStaffAction('list_staff', {});
      staffState.teachers = res.teachers || [];
      staffState.hods = res.hods || [];
      staffState.assignments = res.assignments || [];
      staffState.options = res.options || { classes:[], programmes:[], departments:[], terms:[] };
      renderStaff();
      setMessage('staffMessage', '', false);
    } catch (e) { console.error(e); setMessage('staffMessage', e.message || 'Could not load staff accounts.', true); }
  }

  function renderStaff() {
    var hodBody = $('hodRows');
    var tBody = $('teacherRows');
    if (hodBody) {
      if (!staffState.hods.length) { hodBody.innerHTML = '<tr><td colspan="6" class="muted">No HOD accounts yet.</td></tr>'; }
      else {
        hodBody.innerHTML = staffState.hods.map(function(h){
          var active = h.is_active !== false && h.status !== 'inactive';
          return '<tr><td>'+escapeHtml(h.full_name)+'</td><td>'+escapeHtml(h.email||'—')+'</td><td>'+escapeHtml(h.staff_id||'—')+'</td><td>'+escapeHtml(h.department||'—')+'</td><td>'+(active?'<span class="badge approved">Active</span>':'<span class="badge rejected">Inactive</span>')+'</td><td style="white-space:nowrap;"><button class="button button-outline btn-sm" data-hod-edit="'+escapeHtml(h.user_id)+'">Edit</button> <button class="button button-outline btn-sm" data-hod-toggle="'+escapeHtml(h.user_id)+'" data-active="'+(active?'1':'0')+'">'+(active?'Deactivate':'Activate')+'</button></td></tr>';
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
      }
    }
    if (tBody) {
      if (!staffState.teachers.length) { tBody.innerHTML = '<tr><td colspan="6" class="muted">No teacher accounts yet.</td></tr>'; }
      else {
        tBody.innerHTML = staffState.teachers.map(function(tch){
          var active = tch.is_active !== false && tch.status !== 'inactive';
          return '<tr><td>'+escapeHtml(tch.full_name)+'</td><td>'+escapeHtml(tch.email||'—')+'</td><td>'+escapeHtml(tch.staff_id||'—')+'</td><td>'+escapeHtml(tch.department||'—')+'</td><td>'+(active?'<span class="badge approved">Active</span>':'<span class="badge rejected">Inactive</span>')+'</td><td style="white-space:nowrap;"><button class="button button-outline btn-sm" data-teacher-toggle="'+escapeHtml(tch.user_id)+'" data-active="'+(active?'1':'0')+'">'+(active?'Deactivate':'Activate')+'</button></td></tr>';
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
      return '<tr><td>'+escapeHtml(teacherName[a.teacher_user_id] || a.teacher_user_id)+'</td><td>'+escapeHtml(a.class_name||'')+(a.programme?'<div class="muted" style="font-size:11px;">'+escapeHtml(a.programme)+'</div>':'')+'</td><td>'+escapeHtml(a.subject||'')+(a.academic_year?'<div class="muted" style="font-size:11px;">'+escapeHtml(a.academic_year)+'</div>':'')+'</td><td>'+escapeHtml(a.term_name||'—')+'</td><td>'+escapeHtml(a.department||'—')+(inactive?' <span class="muted">(ended)</span>':'')+'</td><td>'+(inactive?'<span class="muted">Ended</span>':'<button class="button button-outline btn-sm" data-remove-assignment="'+escapeHtml(a.id)+'">End</button>')+'</td></tr>';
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
    fillDatalist('assignTermOptions', opts.terms || []);
  }

  function openHodForm(mode, hod) {
    var panel = $('createHodPanel'); if (panel) panel.hidden = false;
    var tpanel = $('createTeacherPanel'); if (tpanel) tpanel.hidden = true;
    var editId = $('hodEditUserId'); if (editId) editId.value = (mode === 'edit' && hod) ? (hod.user_id || '') : '';
    var title = $('hodFormTitle'); if (title) title.textContent = mode === 'edit' ? 'Edit HOD account' : 'Create HOD account';
    var submit = $('hodSubmitBtn'); if (submit) submit.textContent = mode === 'edit' ? 'Save HOD changes' : 'Create HOD account';
    var cancel = $('cancelHodEditBtn'); if (cancel) cancel.hidden = mode !== 'edit';
    var pwd = $('hodPassword'); if (pwd) { pwd.required = mode !== 'edit'; pwd.value = ''; pwd.placeholder = mode === 'edit' ? 'Leave blank to keep current password (not changed here)' : ''; pwd.disabled = mode === 'edit'; }
    if ($('hodFullName')) $('hodFullName').value = hod && hod.full_name ? hod.full_name : '';
    if ($('hodStaffId')) $('hodStaffId').value = hod && hod.staff_id ? hod.staff_id : '';
    if ($('hodEmail')) $('hodEmail').value = hod && hod.email ? hod.email : '';
    if ($('hodPhone')) $('hodPhone').value = hod && hod.phone ? hod.phone : '';
    if ($('hodDepartment')) $('hodDepartment').value = hod && hod.department ? hod.department : '';
    if ($('hodStatus')) $('hodStatus').value = hod && hod.is_active === false ? 'inactive' : 'active';
    if (panel) panel.scrollIntoView({behavior:'smooth',block:'start'});
  }
  function resetHodForm() {
    var form = $('createHodForm'); if (form) form.reset();
    var editId = $('hodEditUserId'); if (editId) editId.value = '';
    var title = $('hodFormTitle'); if (title) title.textContent = 'Create HOD account';
    var submit = $('hodSubmitBtn'); if (submit) submit.textContent = 'Create HOD account';
    var cancel = $('cancelHodEditBtn'); if (cancel) cancel.hidden = true;
    var pwd = $('hodPassword'); if (pwd) { pwd.required = true; pwd.disabled = false; pwd.placeholder = ''; }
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
      var panel=$('createHodPanel'); if(panel) panel.hidden=true;
      await loadStaff();
    } catch(err) { console.error(err); setMessage('createHodMessage', err.message || 'Could not save HOD account.', true); }
    finally { if (btn) btn.disabled = false; }
  }

  function openTeacherForm(mode, teacher) {
    var panel = $('createTeacherPanel'); if (panel) panel.hidden = false;
    var hpanel = $('createHodPanel'); if (hpanel) hpanel.hidden = true;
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
        term_name: $('assignTerm').value.trim() || null,
        academic_year: $('assignAcademicYear') ? $('assignAcademicYear').value.trim() || null : null,
        department: $('assignDepartment').value.trim() || null,
        programme: $('assignProgramme') ? $('assignProgramme').value.trim() || null : null
      });
      $('assignClassName').value=''; $('assignSubject').value=''; $('assignTerm').value=''; $('assignDepartment').value='';
      if ($('assignAcademicYear')) $('assignAcademicYear').value=''; if ($('assignProgramme')) $('assignProgramme').value='';
      setMessage('assignTeacherMessage','Assignment added.',false);
      showToast('Assignment added.');
      await loadStaff();
    } catch(err) { console.error(err); setMessage('assignTeacherMessage', err.message || 'Could not add assignment.', true); }
    finally { if (btn) btn.disabled = false; }
  }





  document.addEventListener('DOMContentLoaded', function () {
    initPasswordToggles(document);
    $('loginForm').addEventListener('submit', signIn);
    $('logoutButton').addEventListener('click', signOut);
    var applicationForm = $('applicationForm');
    if (applicationForm) applicationForm.addEventListener('submit', createApplication);

    var hodForm = $('createHodForm'); if (hodForm) hodForm.addEventListener('submit', handleCreateHod);

    var refreshTeacherRequestsBtn = $('refreshTeacherRequestsBtn'); if (refreshTeacherRequestsBtn) refreshTeacherRequestsBtn.addEventListener('click', loadTeacherRequests);
    var approveTeacherRequestForm = $('approveTeacherRequestForm'); if (approveTeacherRequestForm) approveTeacherRequestForm.addEventListener('submit', approveTeacherRequest);
    var rejectTeacherRequestBtn = $('rejectTeacherRequestBtn'); if (rejectTeacherRequestBtn) rejectTeacherRequestBtn.addEventListener('click', rejectTeacherRequest);
    var closeApproveTeacherRequestBtn = $('closeApproveTeacherRequestBtn'); if (closeApproveTeacherRequestBtn) closeApproveTeacherRequestBtn.addEventListener('click', function(){ $('approveTeacherRequestPanel').hidden = true; });
    var refreshStudentRequestsBtn = $('refreshStudentRequestsBtn'); if (refreshStudentRequestsBtn) refreshStudentRequestsBtn.addEventListener('click', loadStudentRequests);
    var approveStudentRequestForm = $('approveStudentRequestForm'); if (approveStudentRequestForm) approveStudentRequestForm.addEventListener('submit', approveStudentRequest);
    var rejectStudentRequestBtn = $('rejectStudentRequestBtn'); if (rejectStudentRequestBtn) rejectStudentRequestBtn.addEventListener('click', rejectStudentRequest);
    var closeApproveStudentRequestBtn = $('closeApproveStudentRequestBtn'); if (closeApproveStudentRequestBtn) closeApproveStudentRequestBtn.addEventListener('click', function(){ $('approveStudentRequestPanel').hidden = true; });
    document.addEventListener('click', function (e) {
      var approveBtn = e.target.closest('[data-approve-teacher-request]');
      if (approveBtn) { openApproveTeacherRequest(approveBtn.getAttribute('data-approve-teacher-request')); return; }
      var approveStudentBtn = e.target.closest('[data-approve-student-request]');
      if (approveStudentBtn) { openApproveStudentRequest(approveStudentBtn.getAttribute('data-approve-student-request')); return; }
    });
    var createDeptForm = $('createDepartmentForm'); if (createDeptForm) createDeptForm.addEventListener('submit', handleCreateDepartment);
    var addDeptSubjectForm = $('addDepartmentSubjectForm'); if (addDeptSubjectForm) addDeptSubjectForm.addEventListener('submit', handleAddDepartmentSubject);
    var refreshDepartmentsBtn = $('refreshDepartmentsBtn'); if (refreshDepartmentsBtn) refreshDepartmentsBtn.addEventListener('click', loadDepartments);
    var selectedDepartmentSelect = $('selectedDepartmentSelect'); if (selectedDepartmentSelect) selectedDepartmentSelect.addEventListener('change', function(){ departmentState.selectedId = selectedDepartmentSelect.value || ''; });
    var refreshStaffBtn = $('refreshStaffBtn'); if (refreshStaffBtn) refreshStaffBtn.addEventListener('click', function(){ loadTeacherRequests(); loadStudentRequests(); loadStaff(); });
    var openAddHodBtn = $('openAddHodBtn'); if (openAddHodBtn) openAddHodBtn.addEventListener('click', function(){ resetHodForm(); openHodForm('create', null); });
    var closeHodPanelBtn = $('closeHodPanelBtn'); if (closeHodPanelBtn) closeHodPanelBtn.addEventListener('click', function(){ resetHodForm(); var p=$('createHodPanel'); if(p) p.hidden=true; });
    var cancelHodEditBtn = $('cancelHodEditBtn'); if (cancelHodEditBtn) cancelHodEditBtn.addEventListener('click', function(){ resetHodForm(); var p=$('createHodPanel'); if(p) p.hidden=true; });
    var searchInput = $('searchInput');
    if (searchInput) searchInput.addEventListener('input', renderApplications);
    var statusFilter = $('statusFilter');
    if (statusFilter) statusFilter.addEventListener('change', renderApplications);
    var programmeFilter = $('programmeFilter');
    if (programmeFilter) programmeFilter.addEventListener('change', renderApplications);
    var clearBtn = $('clearFiltersButton');
    if (clearBtn) clearBtn.addEventListener('click', clearApplicationFilters);
    var refreshButton = $('refreshButton');
    if (refreshButton) refreshButton.addEventListener('click', function () {
      refreshButton.disabled = true;
      loadApplications().finally(function () { refreshButton.disabled = false; });
    });
    document.querySelectorAll('[data-admin-nav]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        setAdminView(btn.getAttribute('data-admin-nav'));
      });
    });
    var copyBtn = $('copyStudentCredentialsButton');
    if (copyBtn) copyBtn.addEventListener('click', copyCredentials);
    var credDialog = $('enrollmentCredentialsDialog');
    if (credDialog) credDialog.addEventListener('close', function () {
      $('credentialStudentId').value = '';
      $('credentialTemporaryPassword').value = '';
    });
    var cancelRemoveBtn = $('cancelRemoveStudentBtn');
    if (cancelRemoveBtn) cancelRemoveBtn.addEventListener('click', closeRemoveStudentConfirm);
    var confirmRemoveBtn = $('confirmRemoveStudentBtn');
    if (confirmRemoveBtn) confirmRemoveBtn.addEventListener('click', confirmRemoveStudentAction);
    var cancelDeleteAppBtn = $('cancelDeleteApplicationBtn');
    if (cancelDeleteAppBtn) cancelDeleteAppBtn.addEventListener('click', closeDeleteApplicationConfirm);
    var confirmDeleteAppBtn = $('confirmDeleteApplicationBtn');
    if (confirmDeleteAppBtn) confirmDeleteAppBtn.addEventListener('click', confirmDeleteApplicationAction);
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
    var refreshDeletedBtn = $('refreshDeletedStudentsButton');
    if (refreshDeletedBtn) refreshDeletedBtn.addEventListener('click', function () {
      refreshDeletedBtn.disabled = true;
      loadDeletedStudents().finally(function () { refreshDeletedBtn.disabled = false; });
    });
    var delSearch = $('deletedStudentsSearch');
    if (delSearch) delSearch.addEventListener('input', renderDeletedStudentsList);
    setAdminView('applications');
    restoreSession();
  });
})();
