# Glossary

Thuật ngữ của MyEnglishLib. Tên tiếng Anh là định danh trong code. Dùng đúng tên ở đây trong code, test, commit và chữ trên giao diện. Quyết định kiến trúc nằm ở [`docs/adr/`](docs/adr/README.md).

## Lộ trình

**Chặng (stage)**: một trong 10 đoạn từ vựng liên tiếp theo `id` (ví dụ chặng 1 = từ 1 đến 80, chặng 10 = từ 785 đến 880), định nghĩa trong `js/data/roadmap-data.js` (`wordRange`). Chặng 1 đến 5 thuộc A1, chặng 6 đến 10 thuộc A2. Mọi chặng luôn mở, học theo thứ tự nào cũng được: không có khóa chặng. Ngoại lệ duy nhất là chặng 11 **A2 Nâng Cao**.

**A2 Nâng Cao (a2_advance)**: chặng 11, 955 từ A2 Key chưa có trong bộ 880 (`vocabulary_a2_advance.json`, id 881–1835). URL dùng key `stage=a2_advance`. Ẩn hoàn toàn cho tới khi người học đủ 880 từ và bấm **Mở Quà** ở Món Quà Bí Ẩn (hoặc đã học từ A2 Nâng Cao ở máy khác); quy tắc ở `js/core/progress/a2-advance.js`, chỉ `getVocabularyWords()` trong `data-loader.js` quyết định có gộp file này. Lượt có xếp hạng (Mưa Từ, Ghép Cặp) vẫn chỉ dùng 880 từ.
_Avoid_: "level" hay "bài" cho chặng. "Level" chỉ A1/A2 (`level`/`tier` của chặng).

**Checkpoint**: bài kiểm tra cuối chặng (tùy chọn, không chặn chặng nào): 20 câu trắc nghiệm, đạt từ 80% thì chặng được ghi hoàn thành và lưu điểm cao nhất (`CHECKPOINT_QUESTION_COUNT`, `CHECKPOINT_PASS_PERCENT`). Chỉ lượt đầu (không phải làm lại) mới tính vào chặng. Phải có chặng cụ thể.
_Avoid_: gọi mọi bài luyện là "checkpoint".

## Học và ghi nhớ

**Trạng thái từ (word status)**: `new` (chưa chạm), `learning`, `review`, `mastered`. Từ vào `learning` ở lần xem hoặc trả lời đầu tiên; trả lời sai đưa về `learning`; đạt hộp 4 trở lên là `mastered`.

**Hộp Leitner / SRS**: mỗi từ đã chạm nằm trong hộp 1 đến 5; hộp quyết định hạn ôn tiếp theo `dueAt` (`INTERVAL_DAYS`: 1, 3, 7, 14, 30 ngày). Trả lời đúng khi đã đến hạn thì lên một hộp; đúng trước hạn (học nhồi) không đổi hộp; sai thì về hộp 1. Từ đến hạn (`dueAt` đã qua) là "từ cần ôn", gom thành bài Ôn Tập Ngắt Quãng (`mode=srs`, tương đương lọc `due`).

**Đã học (learned)**: từ đã được chạm ít nhất một lần, tức `status` khác `new` hoặc có mặt trong danh sách `learned` (`isLearned`). Một lần lật thẻ sang mặt sau ở flashcard (outcome `view`) hoặc chấm Chưa Nhớ / Đã Nhớ đã tính, và một câu trả lời sai cũng tính. Bấm Tiếp Theo qua thẻ chưa lật không tính (`flashcardOutcome` trong `js/core/practice/flashcard-view.js`). Con số này là "Đã học" trên giao diện và là `learnedCount` trên Leaderboard.
_Câu hỏi mở_: "đã học" hiện nghĩa là "đã thấy", chưa nghĩa là "nhớ được" (xem vấn đề 4 trong `docs/ke-hoach-cai-thien.md`). Có nên nâng ngưỡng (ví dụ phải trả lời đúng một lần, hoặc `review` trở lên) không? Đổi định nghĩa sẽ đổi hạng của mọi người trên Leaderboard.
_Avoid_: dùng "đã học" như "đã thuộc". Từ đã thuộc là `mastered`.

**Mục tiêu hôm nay (daily goal)**: số từ người học muốn luyện mỗi ngày (30 / 50 / 100, mặc định 30). Tính **mọi từ đã luyện trong ngày**: lật thẻ (hoặc chấm thẻ) hoặc trả lời đúng/sai, từ mới hay ôn lại, mỗi từ một lần. Hiện bằng vòng tiến độ trên trang Tiến Trình; vừa đạt thì ăn mừng một lần trong ngày.
_Avoid_: "từ học hôm nay" (dễ hiểu là chỉ từ mới); "chuỗi ngày" (streak là khái niệm khác, không hiện trên giao diện).

**Sổ từ sai (mistake bank)**: các từ từng trả lời sai (`wrongCount > 0`) ở bất kỳ dạng nào. Một từ còn "sai" (active) cho đến khi trả lời đúng liên tiếp `RESOLVE_STREAK` (3) lần thì được "đã khắc phục" (resolved), nhưng vẫn nằm trong sổ. Ôn bằng trắc nghiệm hoặc Mưa Từ ở `mistakes.html`.
_Avoid_: "từ sai" (nhãn nav) và "Sổ từ sai" là một thứ. Không gọi từ đã khắc phục là đã xóa.

## Luyện tập

**Ghép Cặp (match)**: mini-game 60 giây chọn ở trang Kiểm Tra (dạng thứ 5). Bàn 16 thẻ trộn lẫn, chạm hai thẻ cùng nghĩa để ghép (thẻ "từ": chữ Anh hoặc **thẻ loa**; thẻ "gợi": nghĩa Việt). Mỗi lượt chọn **một chế độ**: **Ghép Thẻ** (chữ Anh ↔ nghĩa Việt), **thẻ loa** hoặc **thẻ úp** (nhớ vị trí). Dọn sạch bàn được +5 giây, ghép đúng liên tiếp 5, 10, 15… cặp cũng được +5 giây và chia bàn mới khó hơn từng bậc trong chế độ đó. Ghép liên tiếp được phần thưởng **Đóng Băng** (dừng giờ 3 giây) và **Gợi Ý** (một cặp sáng lên). Mỗi chế độ có bảng xếp hạng riêng (`games/matchPairs|matchAudio|matchMemory/scores/{uid}`), chỉ tính khi chơi mọi từ, mọi chặng.
_Avoid_: "memory game" (thẻ úp chỉ là một mức bàn).

**Practice Session**: một lượt luyện tập thuần dữ liệu (`js/core/session/practice-session.js`): danh sách Question, đáp án đã chọn, điểm, kết thúc, chính sách Checkpoint/làm lại, và state JSON để khôi phục. Mỗi Engine dùng một session, `kind` là `quiz`, `fill-blank`, `scramble` hoặc `mistakes`.
_Avoid_: "bài kiểm tra" cho mọi lượt. Trang `test.html` (nav "Kiểm Tra") chứa mọi dạng luyện; chỉ Checkpoint là bài có cổng. Gọi chung là "bài luyện" hoặc "lượt luyện tập".

**Question**: một câu hỏi trong session, luôn có `targetId` (id của từ được hỏi); trả lời xong thì ghi vào tiến độ của từ đó. Builder nằm ở `js/core/session/*-questions.js`.

**Recorder**: đối tượng Practice Session gọi để ghi kết quả ra ngoài (`recordAnswer`, `finishCheckpoint`, `recordAttempt`, `incrementCompletedTests`). Bản thật là `storageRecorder`; test dùng bản in-memory. Lỗi của recorder không làm hỏng session.

**Engine**: lớp trong `js/engines/` vẽ một dạng bài và nối giao diện với session (quiz, fill-blank, scramble). Engine không tự tính điểm hay ghi storage. Flashcard và Mưa Từ cũng nằm ở `js/engines/` nhưng chưa đi qua Practice Session.

**Tự Chuyển Câu (auto-advance)**: trả lời **đúng** thì sau một nhịp ngắn tự sang câu kế (hoặc màn kết quả nếu là câu cuối), không cần bấm "Tiếp theo". Trả lời sai thì vẫn dừng chờ bấm. Có ở Trắc Nghiệm (cả Checkpoint), Điền Từ, Ghép Câu và luyện Sổ từ sai; bật/tắt bằng công tắc cạnh nút "Đổi Thiết Lập Bài", mặc định bật.
_Avoid_: "tự next", "auto skip" (không bỏ qua câu nào).

**Result screen**: màn kết quả dùng chung cho mọi dạng luyện (`js/components/result-screen.js`); `resultLayout` quyết định chữ, tông màu và nút, `renderResultScreen` chỉ vẽ.

**Mưa Từ (word-rain)**: mini-game gõ từ khi thẻ rơi (gõ đủ chữ là thẻ tự phá, không có Enter; ô gõ chỉ giữ phần chữ còn khớp một thẻ, chữ sai bị bỏ), chọn như một dạng luyện ở `test.html` và `mistakes.html` nhưng có luật riêng (`js/engines/word-rain-rules.js`), điểm cao nhất riêng và bảng xếp hạng riêng (`games/wordRain/scores/{uid}`).
_Avoid_: lẫn điểm Mưa Từ với Leaderboard; hai bảng độc lập.

## Dữ liệu và tài khoản

**Snapshot**: toàn bộ tiến độ cần đồng bộ, đúng các key trong `SNAPSHOT_KEYS` (`js/core/sync/merge.js`: `learned`, `wordProgress`, `stages`, `attempts`...). Lưu cục bộ trong `localStorage` và trên Firestore ở `users/{uid}/data/progress`. Sync gộp hai snapshot theo từng từ.

**Guest / Account**: Guest là người dùng chưa đăng nhập, tiến độ chỉ ở `localStorage`. Account là người dùng đã đăng nhập Google, snapshot được đồng bộ lên cloud. Lần đầu đăng nhập, tiến độ guest được gộp vào account (`mergeGuestIntoCloud`) rồi chỉ gộp một lần.
_Avoid_: gọi guest là "offline". Account cũng có thể đang offline (`status: offline`), lúc đó snapshot chờ sync.

**Leaderboard entry**: một hàng của bảng xếp hạng cộng đồng, tài liệu `leaderboard/{uid}` do chính client ghi (`learnedCount`, `studyTimeSeconds`, `completedTests`, `streak`, `badge`, ...). Xếp theo `learnedCount` rồi `studyTimeSeconds` (`compareEntries`). Chỉ có với Account.
_Avoid_: "Rank" và "Bảng Xếp Hạng" đều chỉ Leaderboard.

## Giao diện

**Shell / partials**: phần `<head>` và header dùng chung, nguồn ở `partials/`, sao chép vào vùng `<!-- shell:… -->` của từng trang bằng `npm run shell`. Không sửa tay vùng đó.

**Âm Hiệu Ứng / Giọng Đọc (sound prefs)**: hai công tắc trong menu tài khoản, lưu trên máy (`js/core/sound-prefs.js`). Âm Hiệu Ứng = tiếng ngắn tổng hợp (`sfx`: đúng/sai, gõ, kết quả, Mưa Từ). Giọng Đọc = chỉ các lần **tự đọc** (`speakAuto`); bấm nút loa thì vẫn đọc.
_Avoid_: gọi chung là "âm thanh" khi chỉ nói một trong hai; gọi giọng đọc là "phát âm" khi nói về công tắc.

**Hoạt ảnh (motion)**: chuyển động trên giao diện: nút nảy khi nhả, chip nảy khi chọn, chuyển câu, điểm đếm lên, lật thẻ. Bật/tắt bằng công tắc **Chuyển Động Mượt** trong menu tài khoản (mặc định bật, lưu trên máy); tắt thì không có Hạt và pháo giấy.
_Avoid_: "hiệu ứng" (dễ lẫn với Âm Hiệu Ứng).

**Hạt (particles)**: các chấm, ngôi sao, trái tim bắn ra từ chỗ người học vừa làm đúng hoặc đạt được gì đó (trả lời đúng, "Đã Nhớ", thả tim, phá ô Mưa Từ). Trả lời đúng liên tiếp càng dài thì Hạt càng nhiều. **Ăn mừng lớn** là pháo giấy phủ màn hình ở mốc thành tích (kết quả từ 80%, qua Checkpoint, kỷ lục mới).
_Avoid_: gọi Hạt là "pháo giấy" (pháo giấy chỉ dành cho ăn mừng lớn).

**Cài ứng dụng (install)**: thêm web vào màn hình chính hoặc desktop để mở như một app riêng (không có thanh địa chỉ). Cài đặt không có nghĩa là chạy offline: app vẫn cần mạng.
_Avoid_: "tải app" (không có file tải về); "cài đặt" khi nói về các công tắc trong menu (đó là tuỳ chọn).

**Thông báo hệ thống (system notification)**: thông báo của hệ điều hành, hiện cả khi tab bị ẩn. Chỉ gửi khi người dùng đã bật trong menu tài khoản và trình duyệt đã cấp quyền; chỉ gửi khi app đang mở (kể cả ẩn), không gửi khi app đã đóng. Có hai loại: có người vào phòng Mưa Từ đối kháng của bạn, và nhắc ôn từ cần ôn (tối đa một lần mỗi ngày).
_Avoid_: gọi chung là "thông báo" khi nói về modal/toast. Modal/toast là thông báo trong trang (`notification-modal.js`).
