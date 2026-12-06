'use strict';

const triggers = document.querySelectorAll('.brochure-trigger');
const dialog = document.querySelector('#brochure-download-dialog');
const form = document.querySelector('#brochure-download-form');
const downloadPreferenceKey = 'kaphi-brochure-download-completed';

if (triggers.length && dialog && form) {
  const success = dialog.querySelector('#brochure-download-success');
  const close = dialog.querySelector('.close');
  const download = success?.querySelector('a');
  const submit = form.querySelector('button[type="submit"]');
  const errorMessage = form.querySelector('#brochure-download-error');
  if (!success || !close || !download || !submit || !errorMessage) throw new Error('Brochure download dialog is incomplete.');

  const hasCompletedDownload = () => {
    try {
      return window.localStorage.getItem(downloadPreferenceKey) === 'true';
    } catch (error) {
      console.error('Unable to read brochure download preference.', error);
      return false;
    }
  };
  const rememberCompletedDownload = () => {
    try {
      window.localStorage.setItem(downloadPreferenceKey, 'true');
    } catch (error) {
      console.error('Unable to save brochure download preference.', error);
    }
  };

  let activeTrigger;
  if (!hasCompletedDownload()) dialog.showModal();
  triggers.forEach(trigger => trigger.addEventListener('click', event => {
    event.preventDefault();
    activeTrigger = trigger;
    if (!dialog.open) dialog.showModal();
  }));
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener('close', () => activeTrigger?.focus());
  let saving = false;
  let lastPayload;
  let requestId;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (saving || !form.reportValidity()) return;

    const fields = new FormData(form);
    const details = {
      name: fields.get('name'), email: fields.get('email'), phone: fields.get('phone'),
      company: fields.get('company'), consent: fields.get('consent') === 'on',
      website: fields.get('website'), source: window.location.pathname
    };
    const payload = JSON.stringify(details);
    const originalLabel = submit.textContent;
    saving = true;
    submit.disabled = true;
    submit.textContent = 'Saving your details…';
    form.setAttribute('aria-busy', 'true');
    errorMessage.hidden = true;
    errorMessage.textContent = '';
    try {
      if (payload !== lastPayload || !requestId) requestId = crypto.randomUUID();
      lastPayload = payload;
      const response = await fetch('/api/brochure-leads', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...details, requestId }),
        signal: AbortSignal.timeout(35000)
      });
      const result = await response.json();
      if (!response.ok || result.ok !== true) throw new Error(result.error || 'We could not save your details. Please try again.');
      form.hidden = true;
      success.hidden = false;
      rememberCompletedDownload();
      form.reset();
      download.click();
      download.focus();
    } catch (error) {
      errorMessage.textContent = ['TimeoutError', 'TypeError', 'SyntaxError'].includes(error.name)
        ? 'We could not confirm your details were saved. Please try again, or call +91 80507 19520.'
        : error.message;
      errorMessage.hidden = false;
    } finally {
      saving = false;
      submit.disabled = false;
      submit.textContent = originalLabel;
      form.removeAttribute('aria-busy');
    }
  });
}
