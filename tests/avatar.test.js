import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { avatarInitial, avatarHtml } from '../js/components/avatar.js';

describe('avatarInitial', () => {
  test('chữ cái đầu viết hoa, bỏ khoảng trắng; tên rỗng → ?', () => {
    assert.equal(avatarInitial('  khoa pham'), 'K');
    assert.equal(avatarInitial('Đức'), 'Đ');
    assert.equal(avatarInitial(''), '?');
    assert.equal(avatarInitial(null), '?');
  });
});

describe('avatarHtml', () => {
  test('có ảnh: <img class="avatar"> giữ chữ cái để lùi về khi lỗi', () => {
    const html = avatarHtml('Khoa', 'https://x/p.png', 'is-lg');
    assert.match(html, /^<img class="avatar is-lg" src="https:\/\/x\/p\.png"/);
    assert.match(html, /data-initial="K"/);
  });

  test('không có ảnh hoặc URL không an toàn: vòng chữ cái', () => {
    assert.equal(avatarHtml('uyên', ''), '<span class="avatar avatar-fallback">U</span>');
    assert.equal(avatarHtml('An', 'javascript:alert(1)'), '<span class="avatar avatar-fallback">A</span>');
  });

  test('tên có ký tự HTML được escape', () => {
    assert.equal(avatarHtml('<b>', ''), '<span class="avatar avatar-fallback">&lt;</span>');
  });
});
