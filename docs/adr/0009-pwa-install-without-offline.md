# 0009. Cài được như app, nhưng không offline và không push từ server

Status: Accepted, phần không cache/không offline đã được thay bằng [0010](0010-offline-network-first.md)

## Context
Người dùng muốn cài web lên màn hình chính và nhận thông báo (có người vào phòng Mưa Từ, nhắc ôn). Cài đặt cần manifest + service worker. Service worker cache file sẽ lấn quyền header `no-cache` (ADR 0003) và buộc phải có cơ chế đổi phiên bản cache, tức gần như kéo theo build step (ADR 0001). Thông báo khi app đã đóng cần Web Push: FCM, lưu token, và Cloud Function chạy theo lịch, mà Cloud Functions bắt buộc gói Blaze và là backend đầu tiên của site.

## Decision
`sw.js` ở gốc **không có sự kiện `fetch` và không cache gì**: chỉ để trình duyệt cho cài và để hiện/bấm thông báo (`notificationclick`). Thông báo hệ thống là thông báo tại máy, do trang đang mở (kể cả tab ẩn) gửi qua `registration.showNotification`; không có push từ server. Công tắc lưu trên máy (`js/core/notify-prefs.js`), không đồng bộ tài khoản.

## Consequences
- Bản mới vẫn tới ngay như trước; không phải đổi tên cache hay nhắc "tải lại để cập nhật".
- App cài rồi vẫn cần mạng; mất mạng thì hiện trang lỗi của trình duyệt.
- Không nhắc được khi app đã đóng. Muốn có thì thêm Web Push (FCM + Cloud Function theo lịch, gói Blaze) và viết ADR mới.
- Service worker đã cài bám lâu trên máy người dùng. Muốn gỡ thì deploy một `sw.js` tự `unregister()`, đừng chỉ xoá file.
- Thêm `fetch` handler hay cache sau này là đảo ngược ADR này và đụng ADR 0003.
