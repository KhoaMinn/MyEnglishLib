# Architecture Decision Records

Mỗi file ghi một quyết định còn đúng hôm nay và dễ bị muốn đảo ngược. Định dạng: Status, Context, Decision, Consequences. Thuật ngữ: [`GLOSSARY.md`](../../GLOSSARY.md).

| # | Quyết định |
|---|------------|
| [0001](0001-no-build-step.md) | Không build step: ES modules chạy nguyên bản |
| [0002](0002-firebase-from-cdn.md) | Firebase SDK nạp từ CDN gstatic, không dùng gói npm |
| [0003](0003-no-cache-busting.md) | Không `?v=`; Hosting trả `Cache-Control: no-cache` |
| [0004](0004-shell-partials.md) | Head/header dùng chung qua `partials/` và `sync-shell`, kết quả được commit |
| [0005](0005-pure-core-with-seams.md) | Core thuần và seam tiêm vào (port, recorder, adapter); test đặt ở seam |
| [0006](0006-test-page-hosts-practice-modes.md) | Quiz, fill-blank, scramble là các dạng của `test.html` |
| [0007](0007-per-word-sync-merge.md) | Sync gộp theo từng từ; không đẩy local sau khi đọc cloud lỗi |
| [0008](0008-client-written-leaderboard.md) | Leaderboard do client ghi dưới rules chặt |
| [0009](0009-pwa-install-without-offline.md) | Cài được như app; thông báo chỉ tại máy (phần không cache đã thay bằng 0010) |
| [0010](0010-offline-network-first.md) | Dùng offline: service worker mạng trước, tải sẵn theo danh sách băm |

Thêm ADR mới: số kế tiếp, tên `NNNN-ten-ngan.md`, dưới 25 dòng, và thêm một dòng vào bảng trên. Chỉ ghi quyết định khó đảo ngược, gây bất ngờ khi thiếu ngữ cảnh, và có đánh đổi thật.
