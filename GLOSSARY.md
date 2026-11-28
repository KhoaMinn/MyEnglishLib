# Glossary

Thuật ngữ của MyEnglishLib. Tên tiếng Anh là định danh trong code. Dùng đúng tên ở đây trong code, test, commit và chữ trên giao diện. Quyết định kiến trúc nằm ở [`docs/adr/`](docs/adr/README.md).

## Lộ trình

**Chặng (stage)**: một trong 10 đoạn từ vựng liên tiếp theo `id` (ví dụ chặng 1 = từ 1 đến 80, chặng 10 = từ 785 đến 880), định nghĩa trong `js/data/roadmap-data.js` (`wordRange`). Chặng 1 đến 5 thuộc A1, chặng 6 đến 10 thuộc A2. Chặng sau mở khóa khi qua Checkpoint của chặng trước.
_Avoid_: "level" hay "bài" cho chặng. "Level" chỉ A1/A2 (`level`/`tier` của chặng).

**Checkpoint**: bài kiểm tra cổng của một chặng: 20 câu trắc nghiệm, đạt từ 80% thì chặng hoàn thành và mở chặng kế (`CHECKPOINT_QUESTION_COUNT`, `CHECKPOINT_PASS_PERCENT`). Chỉ lượt đầu (không phải làm lại) mới tính vào chặng. Phải có chặng cụ thể.
_Avoid_: gọi mọi bài luyện là "checkpoint".

## Học và ghi nhớ

**Trạng thái từ (word status)**: `new` (chưa chạm), `learning`, `review`, `mastered`. Từ vào `learning` ở lần xem hoặc trả lời đầu tiên; trả lời sai đưa về `learning`; đạt hộp 4 trở lên là `mastered`.

**Hộp Leitner / SRS**: mỗi từ đã chạm nằm trong hộp 1 đến 5; hộp quyết định hạn ôn tiếp theo `dueAt` (`INTERVAL_DAYS`: 1, 3, 7, 14, 30 ngày). Trả lời đúng khi đã đến hạn thì lên một hộp; đúng trước hạn (học nhồi) không đổi hộp; sai thì về hộp 1. Từ đến hạn (`dueAt` đã qua) là "từ cần ôn", gom thành bài Ôn Tập Ngắt Quãng (`mode=srs`, tương đương lọc `due`).

**Đã học (learned)**: từ đã được chạm ít nhất một lần, tức `status` khác `new` hoặc có mặt trong danh sách `learned` (`isLearned`). Một lần lật thẻ ở flashcard (outcome `view`) đã tính, và một câu trả lời sai cũng tính. Con số này là "Đã học" trên giao diện và là `learnedCount` trên Leaderboard.
_Câu hỏi mở_: "đã học" hiện nghĩa là "đã thấy", chưa nghĩa là "nhớ được" (xem vấn đề 4 trong `docs/ke-hoach-cai-thien.md`). Có nên nâng ngưỡng (ví dụ phải trả lời đúng một lần, hoặc `review` trở lên) không? Đổi định nghĩa sẽ đổi hạng của mọi người trên Leaderboard.
_Avoid_: dùng "đã học" như "đã thuộc". Từ đã thuộc là `mastered`.

**Sổ từ sai (mistake bank)**: các từ từng trả lời sai (`wrongCount > 0`) ở bất kỳ dạng nào. Một từ còn "sai" (active) cho đến khi trả lời đúng liên tiếp `RESOLVE_STREAK` (3) lần thì được "đã khắc phục" (resolved), nhưng vẫn nằm trong sổ. Ôn bằng trắc nghiệm hoặc Mưa Từ ở `mistakes.html`.
_Avoid_: "từ sai" (nhãn nav) và "Sổ từ sai" là một thứ. Không gọi từ đã khắc phục là đã xóa.

## Luyện tập

**Practice Session**: một lượt luyện tập thuần dữ liệu (`js/core/session/practice-session.js`): danh sách Question, đáp án đã chọn, điểm, kết thúc, chính sách Checkpoint/làm lại, và state JSON để khôi phục. Mỗi Engine dùng một session, `kind` là `quiz`, `fill-blank`, `scramble` hoặc `mistakes`.
_Avoid_: "bài kiểm tra" cho mọi lượt. Trang `test.html` (nav "Kiểm Tra") chứa mọi dạng luyện; chỉ Checkpoint là bài có cổng. Gọi chung là "bài luyện" hoặc "lượt luyện tập".

**Question**: một câu hỏi trong session, luôn có `targetId` (id của từ được hỏi); trả lời xong thì ghi vào tiến độ của từ đó. Builder nằm ở `js/core/session/*-questions.js`.

**Recorder**: đối tượng Practice Session gọi để ghi kết quả ra ngoài (`recordAnswer`, `finishCheckpoint`, `recordAttempt`, `incrementCompletedTests`). Bản thật là `storageRecorder`; test dùng bản in-memory. Lỗi của recorder không làm hỏng session.

**Engine**: lớp trong `js/engines/` vẽ một dạng bài và nối giao diện với session (quiz, fill-blank, scramble). Engine không tự tính điểm hay ghi storage. Flashcard và Mưa Từ cũng nằm ở `js/engines/` nhưng chưa đi qua Practice Session.

**Result screen**: màn kết quả dùng chung cho mọi dạng luyện (`js/components/result-screen.js`); `resultLayout` quyết định chữ, tông màu và nút, `renderResultScreen` chỉ vẽ.

**Mưa Từ (word-rain)**: mini-game gõ từ khi thẻ rơi, chọn như một dạng luyện ở `test.html` và `mistakes.html` nhưng có luật riêng (`js/engines/word-rain-rules.js`), điểm cao nhất riêng và bảng xếp hạng riêng (`games/wordRain/scores/{uid}`).
_Avoid_: lẫn điểm Mưa Từ với Leaderboard; hai bảng độc lập.

## Dữ liệu và tài khoản

**Snapshot**: toàn bộ tiến độ cần đồng bộ, đúng các key trong `SNAPSHOT_KEYS` (`js/core/sync/merge.js`: `learned`, `wordProgress`, `stages`, `attempts`...). Lưu cục bộ trong `localStorage` và trên Firestore ở `users/{uid}/data/progress`. Sync gộp hai snapshot theo từng từ.

**Guest / Account**: Guest là người dùng chưa đăng nhập, tiến độ chỉ ở `localStorage`. Account là người dùng đã đăng nhập Google, snapshot được đồng bộ lên cloud. Lần đầu đăng nhập, tiến độ guest được gộp vào account (`mergeGuestIntoCloud`) rồi chỉ gộp một lần.
_Avoid_: gọi guest là "offline". Account cũng có thể đang offline (`status: offline`), lúc đó snapshot chờ sync.

**Leaderboard entry**: một hàng của bảng xếp hạng cộng đồng, tài liệu `leaderboard/{uid}` do chính client ghi (`learnedCount`, `studyTimeSeconds`, `completedTests`, `streak`, `badge`, ...). Xếp theo `learnedCount` rồi `studyTimeSeconds` (`compareEntries`). Chỉ có với Account.
_Avoid_: "Rank" và "Bảng Xếp Hạng" đều chỉ Leaderboard.

## Giao diện

**Shell / partials**: phần `<head>` và header dùng chung, nguồn ở `partials/`, sao chép vào vùng `<!-- shell:… -->` của từng trang bằng `npm run shell`. Không sửa tay vùng đó.
