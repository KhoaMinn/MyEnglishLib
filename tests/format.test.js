import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatStudyTime } from '../js/utils/format.js';

test('formatStudyTime: đơn vị tiếng Việt, không viết tắt kiểu h/m/s', () => {
  assert.equal(formatStudyTime(0), '0 giây');
  assert.equal(formatStudyTime(undefined), '0 giây');
  assert.equal(formatStudyTime(29), '29 giây');
  assert.equal(formatStudyTime(60), '1 phút');
  assert.equal(formatStudyTime(11 * 60 + 5), '11 phút');
  assert.equal(formatStudyTime(3600), '1 giờ');
  assert.equal(formatStudyTime(13 * 3600 + 34 * 60 + 59), '13 giờ 34 phút');
});
