import { describe, expect, it } from 'vitest';
import { errorForLog } from './log-sanitize';

describe('errorForLog', () => {
  it('問い合わせの誤り（query と params を持つ）は、名前、文、原因の code と message だけにする（4.3）', () => {
    const cause = Object.assign(new Error('null value in column "lat"'), { code: '23502', detail: 'Failing row contains (138.47, 35.93)' });
    const queryError = Object.assign(new Error('Failed query: insert into "post_locations" ...\nparams: 138.47,35.93'), {
      query: 'insert into "post_locations" ...',
      params: [138.47, 35.93],
      cause,
    });
    const sanitized = errorForLog(queryError);
    expect(sanitized).toEqual({ name: 'Error', query: queryError.query, cause: { code: '23502', message: 'null value in column "lat"' } });
    expect(JSON.stringify(sanitized)).not.toMatch(/138\.47|35\.93/);
  });

  it('原因のない問い合わせの誤りは cause を持たない', () => {
    const queryError = Object.assign(new Error('Failed query: select 1\nparams: 138.47'), { query: 'select 1', params: [138.47] });
    expect(errorForLog(queryError)).toEqual({ name: 'Error', query: 'select 1' });
  });

  it('ほかの値はそのまま返す', () => {
    const err = new Error('boom');
    expect(errorForLog(err)).toBe(err);
    expect(errorForLog('text')).toBe('text');
  });
});
