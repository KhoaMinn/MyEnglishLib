# 0010. Dùng offline: service worker mạng trước, tải sẵn theo danh sách băm

Status: Accepted (thay phần "không cache" của 0009)

## Context
Người dùng muốn app đã cài vẫn học được khi mất mạng. 0009 né cache vì cache lấn header `no-cache` (0003) và thường kéo theo tên cache theo phiên bản, tức build step (0001).

## Decision
`sw.js` có `fetch` handler. File của site đi **mạng trước**: có mạng thì lấy bản mới như cũ và cất vào cache; mất mạng hoặc treo quá 4 giây thì trả bản đã cất. Firebase SDK (URL có số phiên bản) và font Google thì **cache trước**; Firestore, đăng nhập, avatar đi thẳng ra mạng. Để mở được cả trang chưa từng vào, service worker tải sẵn theo `offline-files.json` (mọi trang, JS, CSS, ảnh, hai file từ vựng, kèm mã băm nội dung), chỉ tải lại file đổi mã băm. File này do `npm run offline` dựng ở `predeploy` của `firebase.json`, không commit; `npm start` dựng nó mỗi lần được hỏi.

## Consequences
- Có mạng thì vẫn nhận bản mới ngay, không tên cache, không nhắc "tải lại để cập nhật"; 0003 giữ nguyên.
- Máy tốn khoảng 3–4 MB. Offline học được mọi dạng bài; đăng nhập, đồng bộ, bảng xếp hạng, chơi chung cần mạng (sync tự thử lại khi có mạng).
- Thêm file ở thư mục ngoài `js/ css/ icons/ images/` hay file gốc kiểu mới thì sửa `scripts/offline-manifest.mjs` (`tests/offline.test.js` canh mọi `src`/`href` của trang).
- Deploy không qua Firebase CLI (bỏ qua `predeploy`) thì không có danh sách tải sẵn: vẫn chạy, chỉ offline được những trang đã mở.
- Muốn gỡ: deploy `sw.js` tự xoá cache và `unregister()`, đừng chỉ xoá file.
