# Kiểm thử `firestore.rules`

Luật sai thì người dùng **âm thầm** không lưu được tiến trình hoặc bảng xếp hạng. Có hai lớp bảo vệ.

## 1. Tự động: `npm test` (không cần Java/emulator)

`tests/firestore-rules.test.js` đọc `firestore.rules` dạng văn bản và:

- kiểm tra cấu trúc: `rules_version`, ngoặc cân bằng, mọi `match` lá có `allow`, khối cuối là catch-all `allow read, write: if false`, không có `allow write: if true`;
- đối chiếu với code: `hasOnly` của `users/{uid}/data/progress` = `SNAPSHOT_KEYS` + `updatedAt` (`js/core/sync/merge.js`, `buildProgressDoc`); `hasOnly` của `leaderboard/{uid}` = key của `buildLeaderboardPayload`; trần số/chuỗi trong luật >= `LEADERBOARD_LIMITS`; trần `learnedCount` = số từ trong `vocabulary_cambridge_a1_a2.json`; mọi collection gốc code truy cập đều có `match`;
- chấm payload thật của client (kể cả đầu vào cực đoan) với từng mệnh đề `&&` của `allow write`, và xác nhận các ca xấu bị chặn.

**Không kiểm được bằng cách này:** `resource` / `resource.data` (so với dữ liệu cũ), `diff().affectedKeys()`, `get()`, và `request.time` thật. Nghĩa là khối `games/.../scores` (chỉ ghi điểm cao hơn) và `duels/**` mới chỉ được kiểm cấu trúc, chưa được chấm điều kiện. Dùng Playground hoặc emulator cho phần này.

Khi đổi luật hoặc `SNAPSHOT_KEYS` / `LEADERBOARD_LIMITS` / số từ vựng: sửa cả hai phía rồi chạy `npm test`; thông báo lỗi dạng "rules cho phép X nhưng code ghi Y".

## 2. Thủ công: Rules Playground

Firebase console -> Firestore Database -> Rules -> **Rules Playground**. Dán luật mới, bấm **Publish** chỉ sau khi tất cả ca dưới đây ra đúng kết quả. Chọn "Authenticated" và đặt Firebase UID (`u1`) khi ca yêu cầu đăng nhập.

Mẫu `leaderboard/u1` hợp lệ (đặt `now` hiện tại; `lastActive`/`updatedAt` là số ms):

```json
{
  "uid": "u1", "displayName": "An", "photoURL": "https://example.com/a.png",
  "learnedCount": 10, "studyTimeSeconds": 600, "completedTests": 2, "streak": 3,
  "badge": "Tân Binh Khởi Động", "updatedAt": 1800000000000, "lastActive": 1800000000000
}
```

Mẫu `users/u1/data/progress` hợp lệ: các key `learned, favorites, streak, lastDate, dailyGoal, todayLearned, studyTime, completedTests, wordProgress, stages, attempts, updatedAt` (ví dụ `learned: []`, `streak: 1`, `lastDate: ""`, `updatedAt: 1800000000000`).

| # | Path | Thao tác | Auth | Dữ liệu | Kết quả |
|---|------|----------|------|---------|---------|
| 1 | `/users/u1/data/progress` | set | `u1` | mẫu tiến trình hợp lệ | **Allow** |
| 2 | `/users/u1/data/progress` | get | `u1` | - | **Allow** |
| 3 | `/users/u1/data/progress` | set | `u2` (người khác) | mẫu hợp lệ | **Deny** |
| 4 | `/users/u1/data/progress` | get | `u2` | - | **Deny** |
| 5 | `/users/u1/data/progress` | set | `u1` | mẫu + `"isAdmin": true` | **Deny** (field lạ) |
| 6 | `/users/u1/data/progress` | set | chưa đăng nhập | mẫu hợp lệ | **Deny** |
| 7 | `/leaderboard/u1` | set | `u1` | mẫu leaderboard hợp lệ | **Allow** |
| 8 | `/leaderboard/u1` | get | chưa đăng nhập | - | **Allow** (đọc công khai) |
| 9 | `/leaderboard/u1` | set | `u1` | `learnedCount: 881` | **Deny** (trần 880) |
| 10 | `/leaderboard/u1` | set | `u1` | `learnedCount: 880` | **Allow** |
| 11 | `/leaderboard/u1` | set | `u1` | `"uid": "u2"` | **Deny** (uid != path) |
| 12 | `/leaderboard/u2` | set | `u1` | mẫu với `"uid": "u1"` | **Deny** (ghi hộ người khác) |
| 13 | `/leaderboard/u1` | set | `u1` | `"photoURL": "http://example.com/a.png"` | **Deny** (chỉ `https://` hoặc rỗng) |
| 14 | `/leaderboard/u1` | set | `u1` | `"photoURL": ""` | **Allow** |
| 15 | `/leaderboard/u1` | set | `u1` | `lastActive` = hiện tại + 10 phút | **Deny** (tương lai quá 5 phút) |
| 16 | `/leaderboard/u1` | set | `u1` | `learnedCount: 1.5` | **Deny** (phải là int) |
| 17 | `/leaderboard/u1` | set | `u1` | mẫu + `"isAdmin": true` | **Deny** |
| 18 | `/leaderboard/u1` | set | chưa đăng nhập | mẫu hợp lệ | **Deny** |
| 19 | `/anything/else` | get hoặc set | `u1` | - | **Deny** (catch-all) |

Lưu ý khi thử ca 7: client ghi leaderboard bằng `setDoc(..., { merge: true })`, nên dữ liệu được so với luật là bản **sau khi gộp** với document cũ. Document leaderboard cũ còn field ngoài allowlist (từ phiên bản trước) sẽ làm mọi lần ghi bị `Deny` cho đến khi xoá field đó. Nếu một người dùng cũ không lên bảng xếp hạng, kiểm tra document của họ trước.

Các khối `games/wordRain/scores/{uid}` và `duels/**` chưa có ca thử trong bảng trên: khi sửa chúng, thêm ca vào bảng. Chúng so với dữ liệu cũ (`resource`) nên Playground phải có sẵn document (tick "Use existing document").

## 3. Chạy emulator sau này (nếu có Java)

Emulator Firestore cần JDK 21+ (máy hiện có Java 1.8 nên **chưa chạy được**; `firebase-tools` đã có). Khi đã cài JDK:

```
firebase emulators:exec --only firestore --project demo-myenglishlib "node --test tests/rules-emulator/*.js"
```

Tests dùng `@firebase/rules-unit-testing` (`initializeTestEnvironment`, `assertSucceeds`, `assertFails`). Gói này chỉ là devDependency, không được thêm vào app (site không có build step); hiện repo chưa có `package.json` dependency nào nên chưa thêm `test:rules`. Chuyển bảng ở mục 2 thành các ca `assertSucceeds`/`assertFails` là cách nhanh nhất.
