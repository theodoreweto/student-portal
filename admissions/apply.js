(function () {
  'use strict';

  var config = window.ATI_ADMISSIONS_SUPABASE_CONFIG || {};
  var sdk = window.supabase;
  var isConfigured = Boolean(
    sdk &&
    config.url &&
    config.publishableKey &&
    config.url.indexOf('YOUR_') === -1 &&
    config.publishableKey.indexOf('YOUR_') === -1
  );
  var client = isConfigured
    ? sdk.createClient(config.url, config.publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false }
    })
    : null;

  var MAX_FILES = 6;
  var MAX_BYTES = 10 * 1024 * 1024;
  var MIME_TO_EXT = {
    'application/pdf': 'pdf',
    'image/jpeg': 'jpg',
    'image/png': 'png'
  };
  var EXT_TO_MIME = {
    pdf: 'application/pdf',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png'
  };

  var selectedFiles = [];
  var submission = { applicationId: null, uploadToken: null, uploaded: 0, failed: [] };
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

  function formatBytes(bytes) {
    if (!bytes) return '0 KB';
    if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  }

  function extensionFor(file) {
    var match = /\.([a-z0-9]+)$/i.exec(String(file.name || ''));
    return match ? match[1].toLowerCase() : '';
  }

  function mimeFor(file) {
    var type = String(file.type || '').toLowerCase();
    if (MIME_TO_EXT[type]) return type;
    var extension = extensionFor(file);
    return EXT_TO_MIME[extension] || '';
  }

  function showToast(message) {
    var toast = $('toast');
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add('show');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      toast.classList.remove('show');
    }, 3200);
  }

  function setMessage(id, message, isError) {
    var element = $(id);
    if (!element) return;
    element.textContent = message || '';
    element.classList.toggle('error', Boolean(isError));
  }

  function renderFiles() {
    var list = $('fileList');
    if (!list) return;
    list.innerHTML = selectedFiles.map(function (file, index) {
      return '<li>' +
        '<span class="file-name">' + escapeHtml(file.name) + '</span>' +
        '<span class="file-size">' + formatBytes(file.size) + '</span>' +
        '<button class="file-remove" type="button" data-remove="' + index + '" aria-label="Remove ' +
          escapeHtml(file.name) + '">Remove</button>' +
        '</li>';
    }).join('');
    list.querySelectorAll('[data-remove]').forEach(function (button) {
      button.addEventListener('click', function () {
        selectedFiles.splice(Number(button.getAttribute('data-remove')), 1);
        renderFiles();
        updateFileMessage('');
      });
    });
  }

  function updateFileMessage(errorMessage) {
    var message = errorMessage || (selectedFiles.length
      ? selectedFiles.length + ' of ' + MAX_FILES + ' documents selected.'
      : '');
    setMessage('fileMessage', message, Boolean(errorMessage));
  }

  function addFiles(fileList) {
    var incoming = Array.prototype.slice.call(fileList || []);
    var problem = '';
    incoming.forEach(function (file) {
      if (selectedFiles.length >= MAX_FILES) {
        problem = 'You can attach up to ' + MAX_FILES + ' documents.';
        return;
      }
      var mime = mimeFor(file);
      if (!mime) {
        problem = file.name + ' is not a PDF, JPEG or PNG file.';
        return;
      }
      if (file.size < 1) {
        problem = file.name + ' is empty.';
        return;
      }
      if (file.size > MAX_BYTES) {
        problem = file.name + ' is larger than 10 MB.';
        return;
      }
      var duplicate = selectedFiles.some(function (existing) {
        return existing.name === file.name &&
          existing.size === file.size &&
          existing.lastModified === file.lastModified;
      });
      if (!duplicate) selectedFiles.push(file);
    });
    renderFiles();
    updateFileMessage(problem);
  }

  function readApplication() {
    var form = $('applicationForm');
    function value(name) {
      var input = form.elements[name];
      return input ? String(input.value || '').trim() : '';
    }
    return {
      applicant_name: value('applicant_name'),
      date_of_birth: value('date_of_birth'),
      gender: value('gender'),
      home_address: value('home_address'),
      applicant_phone: value('applicant_phone'),
      applicant_email: value('applicant_email'),
      guardian_name: value('guardian_name'),
      guardian_phone: value('guardian_phone'),
      guardian_email: value('guardian_email'),
      previous_school: value('previous_school'),
      programme_choice: value('programme_choice'),
      academic_results: value('academic_results'),
      website: value('website')
    };
  }

  function validateApplication(application) {
    if (application.applicant_name.length < 2) {
      return { field: 'applicant_name', message: 'Enter the applicant\'s full legal name.' };
    }
    if (!application.date_of_birth) {
      return { field: 'date_of_birth', message: 'Enter the applicant\'s date of birth.' };
    }
    var birthDate = new Date(application.date_of_birth + 'T00:00:00');
    var today = new Date().toISOString().slice(0, 10);
    if (isNaN(birthDate.getTime()) || application.date_of_birth > today || birthDate.getFullYear() < 1900) {
      return { field: 'date_of_birth', message: 'Enter a valid date of birth.' };
    }
    if (!application.programme_choice) {
      return { field: 'programme_choice', message: 'Enter the programme you are applying for.' };
    }
    if (!application.applicant_email && !application.applicant_phone) {
      return { field: 'applicant_phone', message: 'Provide an applicant email address or phone number.' };
    }
    if (application.applicant_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(application.applicant_email)) {
      return { field: 'applicant_email', message: 'Enter a valid applicant email address.' };
    }
    if (application.guardian_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(application.guardian_email)) {
      return { field: 'guardian_email', message: 'Enter a valid guardian email address.' };
    }
    if (!$('consent').checked) {
      return { field: 'consent', message: 'Confirm that the information provided is accurate.' };
    }
    return null;
  }

  function showValidationError(validation) {
    setMessage('applicationError', validation.message, true);
    var input = validation.field === 'consent'
      ? $('consent')
      : document.querySelector('[name="' + validation.field + '"]');
    if (input) {
      input.setAttribute('aria-invalid', 'true');
      input.focus();
    }
  }

  async function invoke(action, payload) {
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
      throw new Error(detail || result.error.message || 'The admissions service could not be reached.');
    }
    if (result.data && result.data.error) throw new Error(result.data.error);
    return result.data || {};
  }

  async function uploadDocument(file) {
    var mime = mimeFor(file);
    var prepared = await invoke('prepare_public_document_upload', {
      upload_token: submission.uploadToken,
      filename: file.name,
      content_type: mime,
      size_bytes: file.size
    });
    var upload = await client.storage
      .from('admission-documents')
      .uploadToSignedUrl(prepared.object_path, prepared.upload_token, file, {
        contentType: mime,
        upsert: false
      });
    if (upload.error) {
      throw new Error(upload.error.message || 'The document could not be uploaded.');
    }
    await invoke('finalize_public_document', {
      upload_token: submission.uploadToken,
      object_path: prepared.object_path,
      original_filename: file.name,
      content_type: mime,
      size_bytes: file.size
    });
  }

  function uploadSummaryText() {
    var total = selectedFiles.length;
    if (!total) return 'No documents were attached to this application.';
    if (!submission.failed.length) {
      return total + ' document' + (total === 1 ? '' : 's') + ' uploaded successfully.';
    }
    return submission.uploaded + ' of ' + total + ' documents uploaded. ' +
      submission.failed.length + ' failed and can be retried below.';
  }

  function showSuccess() {
    $('applicationPanel').hidden = true;
    $('successPanel').hidden = false;
    $('applicationReference').textContent = submission.applicationId;
    $('uploadSummary').textContent = uploadSummaryText();
    $('retryWrap').hidden = submission.failed.length === 0;
    setMessage('retryMessage', submission.failed.length
      ? 'These files could not be uploaded: ' + submission.failed.map(function (file) {
        return file.name;
      }).join(', ')
      : '', true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setMessage('applicationError', '', false);
    if (!isConfigured) {
      setMessage('applicationError', 'Online applications are not configured yet. Please contact the admissions office.', true);
      return;
    }

    var application = readApplication();
    var validation = validateApplication(application);
    if (validation) {
      showValidationError(validation);
      return;
    }

    var button = $('submitApplicationButton');
    button.disabled = true;
    button.textContent = 'Submitting…';
    submission.failed = [];
    submission.uploaded = 0;

    try {
      var result = await invoke('submit_public_application', { application: application });
      submission.applicationId = result.application_id;
      submission.uploadToken = result.upload_token;

      for (var index = 0; index < selectedFiles.length; index++) {
        setMessage('applicationError', 'Uploading document ' + (index + 1) + ' of ' +
          selectedFiles.length + '…', false);
        try {
          await uploadDocument(selectedFiles[index]);
          submission.uploaded += 1;
        } catch (error) {
          console.error('Document upload failed', error);
          submission.failed.push(selectedFiles[index]);
        }
      }

      setMessage('applicationError', '', false);
      showSuccess();
    } catch (error) {
      console.error('Application submission failed', error);
      setMessage('applicationError', error.message ||
        'The application could not be submitted. Please try again.', true);
    } finally {
      button.disabled = false;
      button.textContent = 'Submit application';
    }
  }

  async function retryUploads() {
    var button = $('retryUploadsButton');
    button.disabled = true;
    button.textContent = 'Retrying…';
    var stillFailed = [];
    for (var index = 0; index < submission.failed.length; index++) {
      setMessage('retryMessage', 'Uploading ' + (index + 1) + ' of ' +
        submission.failed.length + '…', false);
      try {
        await uploadDocument(submission.failed[index]);
        submission.uploaded += 1;
      } catch (error) {
        console.error('Document retry failed', error);
        stillFailed.push(submission.failed[index]);
      }
    }
    submission.failed = stillFailed;
    $('uploadSummary').textContent = uploadSummaryText();
    $('retryWrap').hidden = stillFailed.length === 0;
    setMessage('retryMessage', stillFailed.length
      ? 'These files still could not be uploaded: ' + stillFailed.map(function (file) {
        return file.name;
      }).join(', ')
      : '', true);
    if (!stillFailed.length) showToast('All documents uploaded.');
    button.disabled = false;
    button.textContent = 'Retry failed uploads';
  }

  document.addEventListener('DOMContentLoaded', function () {
    var birthDate = $('dateOfBirth');
    if (birthDate) birthDate.max = new Date().toISOString().slice(0, 10);

    var form = $('applicationForm');
    form.addEventListener('submit', handleSubmit);
    form.addEventListener('input', function (event) {
      if (event.target && event.target.getAttribute) {
        event.target.removeAttribute('aria-invalid');
      }
    });

    var documentInput = $('documentInput');
    documentInput.addEventListener('change', function () {
      addFiles(documentInput.files);
      documentInput.value = '';
    });

    $('retryUploadsButton').addEventListener('click', retryUploads);
    $('submitAnotherButton').addEventListener('click', function () {
      window.location.reload();
    });

    if (!isConfigured) {
      setMessage('applicationError', 'Online applications are not configured yet. Please contact the admissions office.', true);
      $('submitApplicationButton').disabled = true;
    }
  });
})();
