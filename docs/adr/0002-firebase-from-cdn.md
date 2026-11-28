# 0002. Firebase SDK nạp từ CDN gstatic, không dùng gói npm

Status: Accepted

## Context
Không có build step (0001), nên không có bundler để phân giải `import ... from 'firebase/app'`. Trình duyệt chỉ nạp được URL đầy đủ.

## Decision
Mọi import Firebase ở client dùng URL cố định phiên bản, ví dụ `https://www.gstatic.com/firebasejs/12.6.0/firebase-firestore.js` (`js/core/firebase.js`, `sync.js`, `game-scores.js`, `duel.js`, `js/pages/leaderboard.js`). Gói npm `firebase` đã bị xóa khỏi `package.json` (commit `ca7072d`, "Drop the unused firebase npm dependency"). Firebase CLI chỉ dùng để deploy, cài ngoài repo.

## Consequences
- Không có `node_modules` cho Firebase; repo không cần `npm install` để chạy hay test.
- Module import Firebase không chạy được trong Node. Logic cần test phải tách khỏi lớp này và nhận Firestore qua port (xem 0005, 0007).
- Số phiên bản lặp ở nhiều file: nâng SDK phải sửa đồng loạt (`grep gstatic.com/firebasejs`) và giữ mọi file cùng một phiên bản.
- Cần mạng tới `gstatic.com` để dùng đăng nhập và đồng bộ; trang học cục bộ vẫn chạy khi offline.
