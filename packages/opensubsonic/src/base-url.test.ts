import { describe, expect, it } from 'vitest';
import { err, ok } from '@murimusic/core';
import { endpointUrl, parseBaseUrl } from './base-url';

describe('parseBaseUrl', () => {
  it('keeps the subpath and removes trailing slashes', () => {
    expect(parseBaseUrl('https://music.example.test/navidrome/')).toEqual(
      ok('https://music.example.test/navidrome'),
    );
    expect(parseBaseUrl('https://music.example.test///')).toEqual(ok('https://music.example.test'));
  });

  it('trims whitespace and lowercases the origin only', () => {
    expect(parseBaseUrl('  HTTPS://Music.Example.Test/Nav/Case  ')).toEqual(
      ok('https://music.example.test/Nav/Case'),
    );
  });

  it('keeps a non default port', () => {
    expect(parseBaseUrl('https://music.example.test:4533')).toEqual(
      ok('https://music.example.test:4533'),
    );
  });

  it.each([
    ['https://user:pw@music.example.test', 'credentials'],
    ['https://music.example.test/#frag', 'fragment'],
    ['https://music.example.test/?a=1', 'query'],
    ['ftp://music.example.test', 'scheme'],
    ['javascript:alert(1)', 'scheme'],
    ['music.example.test', 'syntax'],
    ['', 'syntax'],
  ])('rejects %s (%s)', (input, field) => {
    expect(parseBaseUrl(input)).toEqual(err({ kind: 'invalid_input', field: `baseUrl.${field}` }));
  });

  it('only accepts plain http when explicitly allowed', () => {
    expect(parseBaseUrl('http://192.168.1.10:4533')).toEqual(
      err({ kind: 'invalid_input', field: 'baseUrl.insecure' }),
    );
    expect(parseBaseUrl('http://192.168.1.10:4533', { allowInsecureHttp: true })).toEqual(
      ok('http://192.168.1.10:4533'),
    );
  });
});

describe('endpointUrl', () => {
  it('builds the .view endpoint under the base url', () => {
    expect(endpointUrl('https://music.example.test/navidrome', 'search3')).toBe(
      'https://music.example.test/navidrome/rest/search3.view',
    );
  });
});
