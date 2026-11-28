# 0003. Không dùng `?v=` để phá cache; Hosting trả `Cache-Control: no-cache`

Status: Accepted

## Context
Cách phổ biến để người dùng nhận bản mới là thêm `?v=123` vào `src`/`href`/`import`. Với ES modules, URL là danh tính của module: cùng một file nạp qua hai URL (`dropdowns.js` và `dropdowns.js?v=2`) được thực thi hai lần, thành hai bản singleton với state riêng. Menu popup vì thế giữ state trên `globalThis` để không vỡ khi bị nạp hai lần (`js/components/dropdowns.js`).

## Decision
Không thêm `?v=` vào script, CSS hay import nào. `firebase.json` gắn `Cache-Control: no-cache` cho `**/*.@(html|js|mjs|css|json)`, nên trình duyệt luôn hỏi lại server (304 khi không đổi). `tests/page-shell.test.js` fail nếu trang có `?v=` trong `src`/`href`.

## Consequences
- Mỗi module có đúng một URL, nên chỉ được đánh giá một lần.
- Mỗi lần tải trang tốn một vòng kiểm tra cho từng file (nhỏ so với quy mô site).
- Đổi sang header cache dài (`max-age`) buộc phải có tên file băm hoặc `?v=`, tức là kéo theo build step (xem 0001). Cân nhắc kỹ trước khi làm.
