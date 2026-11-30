# 0007. Đồng bộ gộp theo từng từ bằng `lastReviewedAt`, không đẩy local sau khi đọc cloud thất bại

Status: Accepted

## Context
Bản đầu ghi đè local bằng cloud (hoặc ngược lại), nên học trên hai máy hay mất tiến độ. Tệ hơn, nếu đọc cloud lỗi mà vẫn đẩy local lên, snapshot rỗng của máy mới hoặc vừa đăng xuất có thể xóa tiến độ trên cloud.

## Decision
Logic ở `js/core/sync/merge.js` và `engine.js`:
- Gộp `wordProgress` theo từng id: bản ghi có `lastReviewedAt` lớn hơn thắng nguyên bản ghi (để `status`, `box`, `dueAt` nhất quán); `correctCount` và `wrongCount` lấy max.
- Khi khởi động, cloud là nguồn gốc: cloud thắng nếu local không "dirty"; local dirty thì gộp (`mergeSameUser`); tiến độ guest gộp một lần vào account (`mergeGuestIntoCloud`).
- Nếu `port.load` lỗi, engine ở trạng thái `offline` với `ready = false`: không ghi gì lên cloud cho tới khi đọc thành công (`retry()` thử lại).

## Consequences
- Học song song hai máy hội tụ về một trạng thái; không còn "cloud đè local".
- Khi hai máy cùng sửa một từ, lần trả lời cũ hơn có thể mất (chấp nhận được).
- Mọi snapshot đi qua `normalizeSnapshot` và có quy tắc gộp; thêm key mới cần sửa `SNAPSHOT_KEYS`, `merge.js` và `firestore.rules`.
- Offline-first: lỗi mạng không làm mất dữ liệu local.
