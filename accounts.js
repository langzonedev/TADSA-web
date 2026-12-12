import {adminSections} from './admin-sections.js';
import {requestInlineConfirmation} from './inline-confirmation.js';

export function node(tag, text, cls) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (cls) element.className = cls;
  return element;
}

export async function accountRequest(path, body, method = 'POST') {
  const response = await fetch('/api/' + path, {method, ...(body === undefined ? {} : {
    headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)
  })});
  const data = await response.json();
  if (!response.ok) throw Object.assign(Error(data.error || 'Account request failed.'), {status: response.status});
  return data;
}

const roleName = role => role === 'administrator' ? 'Account administrator (staff sign-in)' : 'Office coordinator';
const activeLabel = account => account.active ? 'Active' : 'Inactive';

function button(text, cls = 'secondary', type = 'button') {
  const control = node('button', text, cls);
  control.type = type;
  return control;
}

function message(role) {
  const element = node('p', undefined, 'account-message');
  element.setAttribute('role', role);
  return element;
}

function field(parent, title, input) {
  const label = node('label', title);
  input.setAttribute('aria-label', title);
  label.append(input);
  parent.append(label);
  return input;
}

function inputField(parent, label, {type = 'text', maxLength, autocomplete} = {}) {
  const input = node('input');
  input.type = type;
  input.required = true;
  if (maxLength) input.maxLength = maxLength;
  if (autocomplete) input.autocomplete = autocomplete;
  if (type === 'password') {
    input.maxLength = 128;
    if (autocomplete === 'new-password') input.minLength = 12;
  }
  return field(parent, label, input);
}

export function passwordChange(container, onChanged) {
  const form = node('form', undefined, 'panel admin-card form-grid');
  const fields = node('div', undefined, 'admin-fields');
  const current = inputField(fields, 'Current password', {type: 'password', autocomplete: 'current-password'});
  const next = inputField(fields, 'New password', {type: 'password', autocomplete: 'new-password'});
  const error = message('alert'), save = button('Change password', 'primary', 'submit');
  form.append(node('h2', 'Change your password'), node('p', 'Use 12–128 characters. Changing your password signs out all your sessions.', 'field-help'), fields, error, save);
  form.onsubmit = async event => {
    event.preventDefault();
    save.disabled = true;
    try {
      await accountRequest('auth/change-password', {currentPassword: current.value, newPassword: next.value});
      form.reset();
      onChanged();
    } catch (failure) {
      error.textContent = failure.message;
      save.disabled = false;
    }
  };
  container.append(form);
}

function identityFields(form, account) {
  const fields = node('div', undefined, 'admin-fields');
  form.append(fields);
  const username = inputField(fields, 'Username', {maxLength: 60, autocomplete: 'off'});
  const name = inputField(fields, 'Display name', {maxLength: 120, autocomplete: 'off'});
  const role = field(fields, 'Account permission', node('select'));
  role.append(new Option(roleName('coordinator'), 'coordinator'), new Option(roleName('administrator'), 'administrator'));
  const permission = node('label', undefined, 'permission-option');
  const sensitive = node('input');
  sensitive.type = 'checkbox';
  permission.append(sensitive, node('span', 'Access restricted technician details'));
  const permissions = node('div', undefined, 'account-permission');
  permissions.append(permission, node('p', 'Grants access to qualifications, safety training and clearances. Administrators have this access automatically.', 'field-help'));
  fields.append(permissions);
  let coordinatorAccess;
  function reflectRole() {
    sensitive.disabled = role.value === 'administrator';
    sensitive.checked = sensitive.disabled || coordinatorAccess;
  }
  function load(item) {
    username.value = item?.username ?? '';
    username.readOnly = Boolean(item);
    name.value = item?.displayName ?? '';
    role.value = item?.role ?? 'coordinator';
    coordinatorAccess = item?.manageSensitiveDetails ?? false;
    reflectRole();
  }
  sensitive.onchange = () => { coordinatorAccess = sensitive.checked; };
  role.onchange = reflectRole;
  load(account);
  return {fields, username, role, load, read: () => ({
    displayName: name.value, role: role.value, manageSensitiveDetails: coordinatorAccess
  })};
}

// A lost response can follow a committed write. Keep its exact request available for retry.
function accountCommand(scope, run) {
  let pending;
  return async function submit(trigger, status, build, saved, onConflict) {
    if (pending && pending.trigger !== trigger) return;
    await run(async () => {
      if (!pending) {
        const controls = [...scope.querySelectorAll('input, select, button')].filter(control => !control.disabled);
        pending = {trigger, label: trigger.textContent, controls, request: build()};
      }
      const command = pending;
      const release = () => {
        for (const control of command.controls) control.disabled = false;
        trigger.textContent = command.label;
        pending = null;
      };
      for (const control of command.controls) control.disabled = true;
      status.replaceChildren();
      let result;
      try {
        const {path, body, method} = command.request;
        result = await accountRequest(path, body, method);
      } catch (failure) {
        if (failure.status && failure.status < 500) {
          release();
          status.textContent = failure.message;
          if (failure.status === 409) onConflict?.(status);
        } else {
          status.textContent = 'The result could not be confirmed. Retry this action to check it.';
          trigger.textContent = 'Retry ' + command.label.toLowerCase();
          trigger.disabled = false;
        }
        if (trigger.isConnected && document.activeElement === document.body) trigger.focus({preventScroll: true});
        return;
      }
      release();
      saved(result);
    });
  };
}

function createForm(demo, run, onCreated) {
  const form = node('form', undefined, 'panel admin-card form-grid');
  form.append(node('h2', demo ? 'Create demo profile' : 'Create account'), node('p', 'Staff accounts are separate from client and professional profiles.', 'field-help'));
  const identity = identityFields(form);
  const password = inputField(identity.fields, demo ? 'Demo password' : 'Temporary password', {type: 'password', autocomplete: 'new-password'});
  const error = message('alert'), save = button(demo ? 'Create demo profile' : 'Create account', 'primary', 'submit');
  form.append(node('p', demo ? 'Choose a demo-only password of 12–128 characters.' : 'Share the temporary password through your approved local process. The staff member changes it at first sign-in.', 'field-help'), error, save);
  const submit = accountCommand(form, run);
  form.onsubmit = event => {
    event.preventDefault();
    submit(save, error, () => ({path: 'accounts', body: {requestId: crypto.randomUUID(), username: identity.username.value, ...identity.read(), password: password.value}}), account => {
      identity.load(null);
      password.value = '';
      onCreated(account);
    });
  };
  return form;
}

function staffEditor(account, {demo, self, lastAdministrator, run, onSaved, reloadAccount, backToList}) {
  const card = node('section', undefined, 'panel admin-card account-manager');
  const title = node('h2', 'Manage ' + account.displayName);
  title.tabIndex = -1;
  const back = button('Back to staff list', 'text-button account-list-return');
  back.onclick = backToList;
  const form = node('form', undefined, 'form-grid');
  const identity = identityFields(form, account);
  const error = message('alert'), feedback = message('status');
  const actions = node('div', undefined, 'actions');
  const save = button('Save account', 'primary', 'submit');
  const reset = button('Reset password'), access = button(account.active ? 'Remove access' : 'Restore access');
  actions.append(save, reset, access);
  form.append(error, actions);
  const protection = node('p', 'Keep at least one active account administrator.', 'field-help');
  form.append(protection);
  const passwordForm = node('form', undefined, 'form-grid'), resetTitle = node('h3', demo ? 'Set a demo password' : 'Set a temporary password');
  const password = inputField(passwordForm, 'New temporary password', {type: 'password', autocomplete: 'new-password'});
  const resetError = message('alert'), resetActions = node('div', undefined, 'actions');
  const confirmReset = button('Reset password and revoke sessions', 'primary', 'submit'), cancelReset = button('Cancel');
  resetActions.append(confirmReset, cancelReset);
  passwordForm.prepend(resetTitle, node('p', demo ? 'The staff member signs in again with the new demo password.' : 'This signs the staff member out everywhere and requires a password change at next sign-in.', 'field-help'));
  passwordForm.append(resetError, resetActions);
  passwordForm.hidden = true;
  card.append(title, back, feedback, form, passwordForm);
  const submit = accountCommand(card, run);
  const path = 'accounts/' + account.id;
  function protect() {
    const last = lastAdministrator(account);
    protection.hidden = !last;
    access.disabled = last;
    identity.role.options[0].disabled = last;
  }
  function saved(next, text) {
    const wasActive = account.active;
    const changedVersion = next.version !== account.version;
    account = next;
    if (self && changedVersion) { location.reload(); return; }
    title.textContent = 'Manage ' + account.displayName;
    access.textContent = account.active ? 'Remove access' : 'Restore access';
    feedback.textContent = text;
    onSaved(account, text, wasActive !== next.active);
    protect();
  }
  const refresh = status => {
    const reload = button('Load saved account details');
    status.append(' ', reload);
    reload.onclick = () => reloadAccount(account.id, status);
  };
  form.onsubmit = event => {
    event.preventDefault();
    submit(save, error, () => ({path, method: 'PUT', body: {requestId: crypto.randomUUID(), version: account.version, active: account.active, ...identity.read()}}), next => {
      identity.load(next);
      saved(next, 'Account details saved for ' + next.displayName + '.');
      if (save.isConnected) save.focus({preventScroll: true});
    }, refresh);
  };
  reset.onclick = () => {
    feedback.textContent = '';
    form.hidden = true;
    passwordForm.hidden = false;
    password.focus();
  };
  const closeReset = () => {
    password.value = '';
    resetError.replaceChildren();
    passwordForm.hidden = true;
    form.hidden = false;
    reset.focus({preventScroll: true});
  };
  cancelReset.onclick = closeReset;
  passwordForm.onsubmit = event => {
    event.preventDefault();
    submit(confirmReset, resetError, () => ({path: path + '/reset-password', body: {requestId: crypto.randomUUID(), version: account.version, password: password.value}}), next => {
      closeReset();
      saved(next, 'Password reset for ' + next.displayName + '.');
    }, refresh);
  };
  let accessConfirmed = false;
  access.onclick = async () => {
    if (!accessConfirmed) {
      const removing = account.active;
      const identityLabel = account.displayName + ' (' + account.username + ')';
      const allowed = await requestInlineConfirmation(access, {
        title: (removing ? 'Remove access for ' : 'Restore access for ') + identityLabel + '?',
        message: removing
          ? (self ? 'You will be signed out. ' : 'This signs the staff member out everywhere. ') + 'The account will move to Inactive. Its history is kept and an administrator can restore access.'
          : 'This account will move to Active. The staff member can sign in again with their existing credentials.',
        confirmLabel: removing ? 'Confirm removal' : 'Confirm restore',
        isCurrent: () => !card.closest('[hidden]') && !access.disabled
      });
      if (!allowed || accessConfirmed) return;
      accessConfirmed = true;
    }
    await submit(access, error, () => ({path, method: 'PUT', body: {requestId: crypto.randomUUID(), version: account.version, displayName: account.displayName, role: account.role, active: !account.active, manageSensitiveDetails: account.manageSensitiveDetails}}), next => {
      saved(next, (next.active ? 'Access restored for ' : 'Access removed for ') + next.displayName + '.');
    }, refresh);
    if (!access.textContent.startsWith('Retry ')) accessConfirmed = false;
  };
  protect();
  return {card, protect, focusOnNarrowScreen() { if (back.getClientRects().length) title.focus(); }};
}

function staffDirectory(panel, {accounts, currentUser, demo, run}) {
  const layout = node('div', undefined, 'account-directory-layout');
  const directory = node('section', undefined, 'panel admin-card');
  const toolbar = node('div', undefined, 'account-toolbar');
  const search = field(toolbar, 'Search staff accounts', node('input'));
  search.type = 'search';
  const filter = field(toolbar, 'Status', node('select'));
  filter.append(new Option('Active', 'active'), new Option('Inactive', 'inactive'), new Option('All', 'all'));
  const list = node('ul', undefined, 'account-list');
  const empty = node('p', 'No matching staff accounts.', 'field-help');
  const detail = node('div', undefined, 'account-selected');
  const feedback = message('status');
  directory.append(node('h2', 'Staff accounts'), toolbar, feedback, list, empty);
  layout.append(directory, detail);
  panel.append(layout);
  const editors = new Map();
  let selectedId;
  const backToList = () => (list.querySelector('[aria-pressed="true"]') || search).focus();
  const lastAdministrator = account => account.active && account.role === 'administrator' && !accounts.some(other => other.id !== account.id && other.active && other.role === 'administrator');
  const replace = account => {
    const index = accounts.findIndex(item => item.id === account.id);
    if (index < 0) accounts.push(account);
    else accounts[index] = account;
  };
  async function reloadAccount(id, error) {
    try {
      const latest = await accountRequest('accounts', undefined, 'GET');
      const account = latest.items.find(item => item.id === id);
      if (!account) { error.textContent = 'This staff account is no longer available.'; return; }
      replace(account);
      editors.delete(id);
      draw();
      feedback.textContent = 'Latest details loaded for ' + account.displayName + '.';
    } catch (failure) { error.textContent = failure.message; }
  }
  function showEditor(account) {
    if (!account) { detail.replaceChildren(); return; }
    if (!editors.has(account.id)) editors.set(account.id, staffEditor(account, {demo, self: account.id === currentUser.id, lastAdministrator, run, onSaved, reloadAccount, backToList}));
    const editor = editors.get(account.id);
    if (detail.firstChild !== editor.card) detail.replaceChildren(editor.card);
    editor.protect();
    return editor;
  }
  function draw() {
    const query = search.value.trim().toLowerCase();
    const visible = accounts.filter(account =>
      (filter.value === 'all' || account.active === (filter.value === 'active')) &&
      (account.displayName + ' ' + account.username).toLowerCase().includes(query)
    ).sort((a, b) => a.displayName.localeCompare(b.displayName) || a.username.localeCompare(b.username));
    if (!visible.some(account => account.id === selectedId)) selectedId = visible[0]?.id;
    list.replaceChildren();
    for (const account of visible) {
      const item = node('li'), choose = button('', 'account-person');
      choose.setAttribute('aria-label', 'Manage ' + account.displayName + ' (' + account.username + ')');
      choose.setAttribute('aria-pressed', String(account.id === selectedId));
      choose.append(node('strong', account.displayName), node('span', account.username + ' · ' + roleName(account.role) + ' · ' + activeLabel(account)));
      choose.onclick = () => {
        selectedId = account.id;
        for (const b of list.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b === choose));
        showEditor(account).focusOnNarrowScreen();
      };
      item.append(choose);
      list.append(item);
    }
    empty.hidden = Boolean(visible.length);
    showEditor(visible.find(account => account.id === selectedId));
  }
  function onSaved(account, text, accessChanged) {
    const wasSelected = selectedId === account.id;
    replace(account);
    draw();
    if (accessChanged) {
      feedback.textContent = text;
      if (wasSelected && selectedId !== account.id) (list.querySelector('[aria-pressed="true"]') || filter).focus({preventScroll: true});
    }
  }
  filter.onchange = draw;
  search.oninput = draw;
  draw();
  return account => {
    replace(account);
    filter.value = 'active';
    search.value = '';
    selectedId = account.id;
    draw();
    feedback.textContent = 'Account created for ' + account.displayName + '.';
  };
}

export async function renderAccounts(view, setSaving = () => {}) {
  const status = await accountRequest('auth/status', undefined, 'GET');
  const demo = status.mode === 'device-demo';
  view.classList.add('admin-workspace');
  view.append(node('h1', 'Account'));
  if (!status.configured) {
    view.append(node('p', 'Local IT must bootstrap the first administrator before accounts can be managed.'));
    return;
  }
  const user = status.user;
  if (!user) { view.append(node('p', 'Sign in to view your account.')); return; }
  const isAdmin = user.role === 'administrator';
  let saving = false;
  async function run(operation) {
    if (saving) return;
    saving = true;
    setSaving(true);
    try { await operation(); }
    finally { saving = false; setSaving(false); }
  }
  view.append(node('p', 'Signed in as ' + (user.displayName || user.username) + '.'));
  const sections = isAdmin ? adminSections(view, 'Account sections', [['mine', 'My account'], ['staff', 'Staff accounts'], ['create', 'Create account']]) : null;
  const mine = sections?.panels.get('mine') || view;
  if (demo) {
    const summary = node('section', undefined, 'panel admin-card');
    summary.append(node('h2', 'Demo account'), node('p', user.username + ' · ' + roleName(user.role)), node('p', 'Demo accounts use device-local passwords. Use fictional details and demo-only passwords on this device.', 'field-help'));
    mine.append(summary);
  } else passwordChange(mine, () => location.reload());
  if (!isAdmin) {
    mine.append(node('p', 'An account administrator manages access and local password resets.', 'field-help'));
    return;
  }
  const directory = await accountRequest('accounts', undefined, 'GET');
  const selectNew = staffDirectory(sections.panels.get('staff'), {accounts: directory.items, currentUser: user, demo, run});
  sections.panels.get('create').append(createForm(demo, run, account => {
    selectNew(account);
    sections.select('staff');
    sections.panels.get('staff').querySelector('button[aria-pressed="true"]')?.focus({preventScroll: true});
  }));
}
