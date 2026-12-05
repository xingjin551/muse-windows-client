'use strict';

// URL and permission policy for the Muse Windows shell.
//
// Design rule: the app is only a window onto https://muse.ai.
// It never sees or stores passwords, never automates approvals, and
// never lets web content reach Node or the operating system.

const MUSE_HOME = 'https://muse.ai/';

// Hosts the main window may navigate to: Muse itself plus the Meta
// sign-in surfaces Muse redirects through.
const SIGN_IN_HOSTS = [
  'muse.ai',
  'meta.com',
  'facebook.com',
  'instagram.com',
];

function parseUrl(value) {
  try {
    return new URL(String(value));
  } catch {
    return null;
  }
}

function hostMatches(hostname, domain) {
  const host = String(hostname || '').toLowerCase();
  const base = String(domain || '').toLowerCase();
  return host === base || host.endsWith(`.${base}`);
}

function hasCredentials(url) {
  return Boolean(url && (url.username || url.password));
}

function isMuseUrl(value) {
  const url = parseUrl(value);
  return Boolean(
    url &&
      url.protocol === 'https:' &&
      !hasCredentials(url) &&
      hostMatches(url.hostname, 'muse.ai'),
  );
}

function isSignInUrl(value) {
  const url = parseUrl(value);
  if (!url || url.protocol !== 'https:' || hasCredentials(url)) return false;
  return SIGN_IN_HOSTS.some((domain) => hostMatches(url.hostname, domain));
}

// Main-window navigation: Muse and Meta sign-in pages only.
function isAllowedMainNavigation(value) {
  return isMuseUrl(value) || isSignInUrl(value);
}

// Popups (OAuth / identity providers) open in sandboxed child windows.
// Any HTTPS page may appear there, but never with embedded credentials
// and never over plain HTTP.
function isAllowedPopup(value) {
  const url = parseUrl(value);
  return Boolean(url && url.protocol === 'https:' && !hasCredentials(url));
}

// Links handed to the system browser. Only ordinary web and mail links.
function isSafeExternal(value) {
  const url = parseUrl(value);
  if (!url) return false;
  if (url.protocol === 'mailto:') return true;
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
  return !hasCredentials(url);
}

// Permissions (notifications, microphone, clipboard write) are granted
// only to the exact Muse origin, never to sign-in or popup pages.
function isMuseOrigin(value) {
  return isMuseUrl(value);
}

const ALLOWED_MUSE_PERMISSIONS = new Set([
  'notifications',
  'media',
  'clipboard-sanitized-write',
]);

function isPermissionAllowed(permission, requestingUrl) {
  if (!ALLOWED_MUSE_PERMISSIONS.has(permission)) return false;
  return isMuseOrigin(requestingUrl);
}

module.exports = {
  MUSE_HOME,
  SIGN_IN_HOSTS,
  parseUrl,
  hostMatches,
  isMuseUrl,
  isSignInUrl,
  isAllowedMainNavigation,
  isAllowedPopup,
  isSafeExternal,
  isMuseOrigin,
  isPermissionAllowed,
};
