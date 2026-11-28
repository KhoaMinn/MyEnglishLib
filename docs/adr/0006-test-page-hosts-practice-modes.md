# 0006. Quiz, fill-blank và scramble là các dạng của `test.html`

Status: Accepted

## Context
Ba dạng luyện từng có ba trang riêng (`quiz.html`, `fill-blank.html`, `scramble.html`) lặp lại cùng khung chọn chặng/trạng thái/số câu, màn kết quả và logic lưu dở. Mỗi chỗ sửa phải làm ba lần và dễ lệch.

## Decision
Một trang `test.html` (script `js/pages/test-page.js`) chọn dạng bằng `?type=quiz|scramble|fill-blank|word-rain`, đọc cùng bộ tham số qua `js/core/practice/setup.js`. Ba file cũ đã xóa; link cũ được chuyển hướng 301 sang `test.html?type=…` bằng `redirects` trong `firebase.json`.

## Consequences
- Thêm dạng luyện = thêm Engine và một giá trị trong `PRACTICE_TYPES`, không thêm trang.
- Dùng chung một màn kết quả, một cơ chế lưu/khôi phục phiên, một menu cấu hình.
- Chuyển hướng chỉ có trên Hosting: `npm start` (`scripts/serve.mjs`) không bắt chước chúng, nên thử link cũ phải dùng bản deploy hoặc gõ `test.html?type=…` trực tiếp.
- Không khôi phục các trang riêng; giữ `redirects` để link đã chia sẻ không chết.
