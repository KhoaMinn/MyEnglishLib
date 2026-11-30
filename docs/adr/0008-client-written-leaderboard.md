# 0008. Leaderboard do client tự ghi, bảo vệ bằng Firestore rules chặt

Status: Accepted (có giới hạn đã biết, xem Consequences)

## Context
Site không có backend riêng, chỉ Hosting và Firestore. Leaderboard cần số liệu của từng người (từ đã học, giờ học, bài làm), mà số liệu đó sinh ra ở client.

## Decision
Mỗi người tự ghi một tài liệu `leaderboard/{uid}` sau khi đồng bộ (`js/core/sync.js` gọi `buildLeaderboardPayload` trong `js/core/leaderboard-rank.js`). `firestore.rules` chỉ cho ghi đúng uid của mình, đúng tập field, đúng kiểu, trong các cap: `learnedCount` tối đa 880 (số từ), `studyTimeSeconds` tối đa 1 năm, `completedTests` tối đa 100000, `streak` tối đa 3650, `lastActive` không quá 5 phút trong tương lai. Mọi người đọc được. Điểm Mưa Từ (`games/wordRain/scores/{uid}`) chỉ được ghi đè bằng điểm cao hơn.

## Consequences
- Không cần Cloud Functions, không tốn chi phí server.
- Giới hạn đã biết: client vẫn giả được số liệu trong các cap (ví dụ tự đặt `learnedCount` = 880). Rules chỉ chặn giá trị vô lý, không chứng minh số liệu là thật.
- Nếu có gian lận thực tế, chuyển sang Cloud Function tính số liệu từ `users/{uid}/data/progress` rồi ghi vào `leaderboard`, và đóng quyền ghi của client.
- `LEADERBOARD_LIMITS`, payload và rules phải khớp nhau; đổi số từ thì đổi cap `learnedCount` ở cả hai nơi.
