'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const policy = require('../src/policy');

test('main navigation allows Muse and Meta sign-in pages', () => {
  assert.equal(policy.isAllowedMainNavigation('https://muse.ai/'), true);
  assert.equal(policy.isAllowedMainNavigation('https://muse.ai/chat/abc'), true);
  assert.equal(policy.isAllowedMainNavigation('https://accountscenter.meta.com/'), true);
  assert.equal(policy.isAllowedMainNavigation('https://www.facebook.com/dialog/oauth'), true);
});

test('main navigation rejects lookalike and insecure URLs', () => {
  assert.equal(policy.isAllowedMainNavigation('https://muse.ai.evil.example/'), false);
  assert.equal(policy.isAllowedMainNavigation('http://muse.ai/'), false);
  assert.equal(policy.isAllowedMainNavigation('https://user:pass@muse.ai/'), false);
  assert.equal(policy.isAllowedMainNavigation('javascript:alert(1)'), false);
  assert.equal(policy.isAllowedMainNavigation('file:///C:/Windows/win.ini'), false);
  assert.equal(policy.isAllowedMainNavigation('not a url'), false);
});

test('popups allow HTTPS identity providers only', () => {
  assert.equal(policy.isAllowedPopup('https://accounts.google.com/o/oauth2/v2/auth'), true);
  assert.equal(policy.isAllowedPopup('http://accounts.google.com/'), false);
  assert.equal(policy.isAllowedPopup('https://user:pass@example.com/'), false);
  assert.equal(policy.isAllowedPopup('data:text/html,hi'), false);
});

test('external links are limited to web and mail', () => {
  assert.equal(policy.isSafeExternal('https://example.com/page'), true);
  assert.equal(policy.isSafeExternal('http://example.com/page'), true);
  assert.equal(policy.isSafeExternal('mailto:hello@example.com'), true);
  assert.equal(policy.isSafeExternal('file:///etc/passwd'), false);
  assert.equal(policy.isSafeExternal('ms-msdt:/id'), false);
  assert.equal(policy.isSafeExternal('https://user:pass@example.com/'), false);
});

test('permissions are granted only to the Muse origin', () => {
  assert.equal(policy.isPermissionAllowed('notifications', 'https://muse.ai/chat'), true);
  assert.equal(policy.isPermissionAllowed('media', 'https://muse.ai/chat'), true);
  assert.equal(policy.isPermissionAllowed('notifications', 'https://www.facebook.com/'), false);
  assert.equal(policy.isPermissionAllowed('geolocation', 'https://muse.ai/chat'), false);
  assert.equal(policy.isPermissionAllowed('clipboard-sanitized-write', 'https://evil.example/'), false);
});
