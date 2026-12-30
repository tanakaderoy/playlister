import { describe, expect, it } from 'vitest';
import { ProviderError } from '../errors';
import { errorDetails, redactSecrets } from './errorDetails';

describe('redactSecrets', () => {
  it.each([
    [
      'GET https://api.spotify.com/v1/search?q=abc&type=track failed',
      'GET https://api.spotify.com/v1/search failed',
    ],
    ['at https://user:pw@example.com/cb#access_token=abc.def', 'at https://example.com/cb'],
    ['redirect /oauth/spotify?code=AQDx&state=xyz', 'redirect /oauth/spotify'],
    ['Authorization: Bearer abc123', 'Authorization: [hidden] [hidden]'],
    ['{"refresh_token":"AQAbc","x":1}', '{"refresh_token":"[hidden]","x":1}'],
    ['invalid code=4/0AbCd', 'invalid code=[hidden]'],
    ['Cookie: SID=a1; SAPISID=b2', 'Cookie: [hidden]'],
    ['key BQDa1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6 was refused', 'key [hidden] was refused'],
  ])('cleans %s', (input, expected) => {
    expect(redactSecrets(input)).toBe(expected);
  });

  it('leaves ordinary text and short ids alone', () => {
    const text = 'HTTP 500 for playlist 37i9dQZF1DXcBWIGoYBM5M';
    expect(redactSecrets(text)).toBe(text);
  });

  it('cuts a long message', () => {
    expect(redactSecrets('a '.repeat(600))).toHaveLength(501);
  });
});

describe('errorDetails', () => {
  it('keeps the code, service and status of a provider error', () => {
    const error = new ProviderError({
      code: 'upstream_error',
      provider: 'spotify',
      status: 502,
      message: 'HTTP 502',
    });
    expect(errorDetails(error)).toEqual({
      code: 'upstream_error',
      provider: 'spotify',
      status: 502,
      message: 'HTTP 502',
    });
  });

  it('reads the error stored on a job', () => {
    expect(errorDetails({ code: 'unknown', message: 'boom', at: 1 }).code).toBe('unknown');
    expect(errorDetails({ code: 'timeout', message: 'slow', at: 1 }).code).toBe('timeout');
  });

  it('calls anything else unknown', () => {
    expect(errorDetails(new TypeError('x is undefined'))).toMatchObject({
      code: 'unknown',
      message: 'TypeError: x is undefined',
    });
    expect(errorDetails('plain').message).toBe('plain');
  });
});
