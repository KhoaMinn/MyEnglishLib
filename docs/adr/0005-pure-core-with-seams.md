# 0005. Core thuần, gắn với môi trường qua seam được tiêm vào; test đặt ở seam

Status: Accepted

## Context
Logic học (tiến độ từ, phiên luyện, đồng bộ, dựng câu hỏi) từng nằm lẫn trong code DOM và `localStorage`, nên chỉ kiểm tra được bằng trình duyệt, và lỗi nặng (vượt checkpoint bằng cách làm lại, ghi đè cloud bằng dữ liệu rỗng) lọt qua. Commit `ae91c0b` tách thành các module sâu.

## Decision
Logic mới là module thuần trong `js/core/**`, chạy được trong Node (không `window`, `localStorage`, import CDN). Phần chạm môi trường được tiêm vào qua seam hẹp:
- Sync engine: `port` (Firestore) và `store` (localStorage), cùng timer và `now` (`js/core/sync/engine.js`; ghép thật ở `js/core/sync.js`).
- Practice Session: `recorder` (`js/core/session/practice-session.js`; bản thật là `storage-recorder.js`).
- Word Progress: `adapter` đọc/ghi (`js/core/progress/word-progress.js`).

Test (`tests/*.test.js`, `npm test`) viết ở các seam này bằng bản giả in-memory. Engine và page chỉ vẽ và gọi module.

## Consequences
- Test nhanh, không trình duyệt, không Firebase; hành vi khó (retry, mất mạng, gộp) kiểm tra được.
- Lớp ghép (`sync.js`, `storage.js`, engines) mỏng và không có test Node; sửa ở đó cần kiểm tra bằng trình duyệt.
- Thêm phụ thuộc môi trường vào module core làm hỏng test: đẩy nó ra một seam mới thay vì import trực tiếp.
- Ngoại lệ còn lại: `flashcard.js` và `word-rain.js` import `storage` trực tiếp; không mở rộng thêm.
