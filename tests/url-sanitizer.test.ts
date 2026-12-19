import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  UrlSanitizationError,
  isSafeUrl,
  sanitizeUrl,
  trySanitizeUrl,
} from '../shared/url-sanitizer.js';

describe('url-sanitizer', () => {
  it('allows http and https URLs and strips tracking parameters', () => {
    const input =
      '  https://example.com/docs?id=42&utm_source=x&utm_medium=social&fbclid=1&gclid=2&yclid=3&mc_cid=4&mc_eid=5&si=6&ref=keep#sec  ';
    const clean = sanitizeUrl(input);

    assert.equal(clean, 'https://example.com/docs?id=42&ref=keep#sec');
    assert.equal(sanitizeUrl('http://localhost:3000/test'), 'http://localhost:3000/test');
  });

  it('strips uppercase UTM parameters as well', () => {
    const clean = sanitizeUrl('https://example.com/?UTM_CAMPAIGN=spring&ok=1');
    assert.equal(clean, 'https://example.com/?ok=1');
  });

  it('rejects dangerous and unsupported protocols', () => {
    const dangerous = [
      'javascript:alert(1)',
      'JAVASCRIPT:void(0)',
      'data:text/html,<script>alert(1)</script>',
      'file:///C:/Windows/System32/drivers/etc/hosts',
      'vbscript:msgbox(1)',
      'ftp://example.com/archive.zip',
    ];

    for (const raw of dangerous) {
      assert.throws(() => sanitizeUrl(raw), UrlSanitizationError);
      assert.equal(isSafeUrl(raw), false);
      const res = trySanitizeUrl(raw);
      assert.equal(res.ok, false);
    }
  });

  it('rejects empty and malformed URLs', () => {
    for (const raw of ['', '   ', 'not a url', '://missing-scheme']) {
      assert.throws(() => sanitizeUrl(raw), UrlSanitizationError);
      assert.equal(isSafeUrl(raw), false);
    }
  });
});
