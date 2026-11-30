# MyEnglishLib — Kế hoạch cải thiện hệ thống

> Website: https://myuyen-344fb.web.app/
> Phạm vi: học từ vựng Cambridge A1 & A2 (880 từ, 10 chặng)

**Lưu ý về phạm vi đánh giá:** khi phân tích, chỉ đọc được phần khung của các trang (menu, trang Kiểm Tra, trang Thẻ Nhớ). Nội dung bản đồ 10 chặng, Từ Điển và Bảng Xếp Hạng được tải bằng JavaScript nên chưa xem được. Nếu một tính năng dưới đây đã có, có thể bỏ qua hoặc dùng phần mô tả để đối chiếu.

---

## 1. Hiện trạng

### Đã có
| Thành phần | Mô tả |
|---|---|
| Lộ trình | 10 chặng, 880 từ Cambridge A1/A2, theo dõi tiến độ |
| Thẻ Nhớ | Flashcard 3D, phát âm, phím tắt (Space, ◀ ▶, P) |
| Kiểm Tra | 3 dạng: Trắc nghiệm, Ghép câu, Điền từ; lọc đã học/chưa học; chọn 10/20/30/tất cả câu; có xác nhận khi hủy bài đang làm |
| Từ Điển | Tra cứu từ |
| Rank | Bảng xếp hạng |
| Tài khoản | Đăng nhập / đăng xuất |

### Vấn đề chính
1. **Các phần tách rời nhau.** Học thẻ, làm bài, xem rank không liên kết thành một vòng học.
2. **Không có cơ chế giúp nhớ lâu.** Từ học xong không được nhắc lại đúng thời điểm.
3. **Bài kiểm tra do người dùng tự cấu hình**, không gắn với lộ trình, nên không có "cổng" nào xác nhận đã thuộc chặng.
4. **"Đã học" chưa có định nghĩa rõ.** Nếu chỉ là "đã lật thẻ" thì chưa phản ánh việc nhớ được.
5. **Thiếu ngữ cảnh.** Học từ đơn lẻ thì nhanh quên và khó dùng.
6. **Thiếu động lực hằng ngày.** Chưa có mục tiêu ngày, chuỗi ngày học, nhắc nhở.

---

## 2. Nguyên tắc thiết kế

- **Nhớ thật, không chỉ "xem qua".** Mọi tính năng mới nên phục vụ việc gợi nhớ chủ động (active recall) và ôn đúng lúc.
- **Một vòng học khép kín:** Học từ mới → Luyện → Checkpoint → Ôn lại theo lịch.
- **Trạng thái của từ là dữ liệu trung tâm.** Flashcard, bài kiểm tra, thống kê, rank đều đọc và ghi cùng một nguồn trạng thái từ.
- **Làm từng bước nhỏ.** Ưu tiên MVP đơn giản chạy được rồi mới nâng cấp.

---

## 3. Lộ trình triển khai đề xuất

| Pha | Nội dung | Ưu tiên |
|---|---|---|
| **Pha 1 — Nền tảng** | Mô hình dữ liệu trạng thái từ, định nghĩa "đã học", sổ từ sai | Rất cao |
| **Pha 2 — Vòng học cốt lõi** | Checkpoint cuối chặng, ôn tập lặp lại ngắt quãng (SRS) | Rất cao |
| **Pha 3 — Chiều sâu học** | Câu ví dụ, dạng bài nghe-gõ, phát âm/IPA | Cao |
| **Pha 4 — Động lực** | Mục tiêu ngày, streak, thống kê, cải tiến bảng xếp hạng | Trung bình |
| **Pha 5 — Mở rộng** | Placement test, hình ảnh, ghi âm, reading/listening ngắn | Thấp hơn |

---

## 4. Chi tiết từng hạng mục

### 4.1. Mô hình dữ liệu và định nghĩa trạng thái từ (Pha 1)

Đây là bước làm trước tiên vì mọi thứ khác dựa vào nó.

**Trạng thái của một từ:**

| Trạng thái | Ý nghĩa |
|---|---|
| `new` | Chưa gặp |
| `learning` | Đã gặp nhưng chưa ổn định (mới học hoặc vừa làm sai) |
| `review` | Đang trong lịch ôn lặp lại |
| `mastered` | Đã thuộc vững (ví dụ đạt hộp 4 trở lên trong SRS) |

**Quy tắc chuyển trạng thái (gợi ý):**
- `new` → `learning`: lần đầu học từ ở flashcard hoặc làm bài có từ đó.
- `learning` → `review`: trả lời đúng ở ít nhất 2 lần khác nhau.
- `review` → `mastered`: đạt hộp cao trong SRS.
- Bất kỳ trạng thái → `learning`: khi trả lời sai (trừ từ `new`).

**Cấu trúc dữ liệu gợi ý** (viết theo kiểu Firestore, đổi lại nếu dùng cơ sở dữ liệu khác):

```text
words/{wordId}                      // dữ liệu tĩnh, dùng chung
  en, ipa, pos, vi
  examples: [{ en, vi }]
  stageId, audioUrl?, imageUrl?, tags?

users/{uid}
  displayName, dailyGoal, streak, longestStreak, lastActiveDate
  totalXp, weeklyXp

users/{uid}/wordProgress/{wordId}
  status: "new" | "learning" | "review" | "mastered"
  box: 0..5                         // hộp SRS
  dueAt: timestamp                  // đến hạn ôn lại
  correctCount, wrongCount
  lastReviewedAt, firstLearnedAt

users/{uid}/stages/{stageId}
  unlocked: boolean
  completed: boolean
  bestScore, attempts
  completedAt?

users/{uid}/attempts/{attemptId}    // lịch sử làm bài
  type: "checkpoint" | "practice" | "review"
  stageId, score, total, startedAt, finishedAt
  answers: [{ wordId, mode, correct, userAnswer }]

users/{uid}/daily/{yyyy-mm-dd}
  newWords, reviews, minutes?, goalReached
```

---

### 4.2. Bài kiểm tra Checkpoint (Pha 2)

#### Mục đích
Xác nhận người học đã nắm chặng trước khi sang chặng tiếp theo, và tạo cảm giác hoàn thành.

#### Các loại checkpoint

| Loại | Khi nào | Nội dung |
|---|---|---|
| **Checkpoint chặng** | Cuối mỗi chặng | 20–30 câu từ chặng đó, trộn 3 dạng bài |
| **Checkpoint tổng ôn** | Sau chặng 3, 6, 9 và chặng 10 | 30–40 câu từ các chặng đã học, ưu tiên từ từng sai |
| **Placement test** (tùy chọn) | Lần đầu vào hệ thống | Lấy mẫu từ mọi chặng, xác định chặng bắt đầu |

#### Quy tắc đạt
- Đạt: **từ 80%** trở lên → hoàn thành chặng, mở chặng tiếp theo, tặng huy hiệu/XP.
- Chưa đạt: hiển thị các từ sai, nút **"Ôn lại từ sai"**, cho làm lại ngay. Mỗi lần làm lại nên lấy bộ câu khác một phần để tránh học vẹt đáp án.
- Không nên khóa cứng tuyệt đối: có thể cho phép **"Bỏ qua chặng"** kèm cảnh báo, vì có người đã biết sẵn.

#### Cách sinh câu hỏi
- Trộn tỷ lệ gợi ý: 50% trắc nghiệm, 25% điền từ, 25% ghép câu (hoặc nghe-gõ khi đã có).
- **Đáp án nhiễu (distractor)** nên lấy từ cùng loại từ (`pos`) và cùng chặng hoặc chặng gần nhau, để không quá dễ đoán.
- Ưu tiên đưa vào các từ đang `learning` hoặc có `wrongCount` cao.
- Mỗi từ xuất hiện tối đa 1–2 lần trong một bài.

#### Logic mở khóa (mã giả)

```js
const PASS_RATE = 0.8;

function finishCheckpoint(stageId, correct, total) {
  const score = correct / total;
  const passed = score >= PASS_RATE;

  saveAttempt({ type: "checkpoint", stageId, score: correct, total });

  if (passed) {
    markStageCompleted(stageId, score);
    unlockStage(stageId + 1);      // nếu còn chặng tiếp theo
    addXp(50 + Math.round(score * 50));
  }
  return { passed, weakWords: getWrongWords() };
}
```

#### Màn hình kết quả
- Điểm và huy hiệu (nếu đạt).
- Danh sách từ sai kèm nghĩa và câu ví dụ.
- Nút: **Ôn lại từ sai** / **Làm lại** / **Sang chặng tiếp**.

---

### 4.3. Ôn tập lặp lại ngắt quãng — Spaced Repetition (Pha 2)

Đây là tính năng giúp nhớ lâu nhất trong danh sách này.

#### Phiên bản MVP: hệ thống hộp Leitner

Mỗi từ ở một hộp từ 1 đến 5. Trả lời đúng thì lên hộp, sai thì về hộp 1.

| Hộp | Khoảng cách đến lần ôn kế tiếp |
|---|---|
| 1 | 1 ngày |
| 2 | 3 ngày |
| 3 | 7 ngày |
| 4 | 14 ngày |
| 5 | 30 ngày |

```js
const INTERVAL_DAYS = { 1: 1, 2: 3, 3: 7, 4: 14, 5: 30 };

function reviewWord(progress, isCorrect, now = new Date()) {
  if (isCorrect) {
    progress.box = Math.min((progress.box || 1) + 1, 5);
    progress.correctCount += 1;
  } else {
    progress.box = 1;
    progress.wrongCount += 1;
  }
  progress.dueAt = addDays(now, INTERVAL_DAYS[progress.box]);
  progress.lastReviewedAt = now;
  progress.status = progress.box >= 4 ? "mastered" : "review";
  if (!isCorrect) progress.status = "learning";
  return progress;
}
```

#### Hàng đợi ôn hằng ngày
- Lấy các từ có `dueAt <= hôm nay`, sắp xếp theo mức quá hạn (quá hạn nhiều lên trước).
- Giới hạn số từ ôn mỗi ngày (ví dụ 30–40) để không gây nản.
- Kết hợp với từ mới: ví dụ mục tiêu ngày = 10 từ mới + toàn bộ từ đến hạn (có trần).

#### Nâng cấp sau: SM-2 đơn giản
Cho phép người học chọn mức độ nhớ sau mỗi thẻ (**Quên / Khó / Được / Dễ**) và điều chỉnh khoảng cách linh hoạt theo hệ số dễ (ease factor). Chỉ nên làm khi Leitner đã ổn định.

#### Giao diện
- Nút **"Ôn hôm nay (N từ)"** nổi bật trên trang chủ, kèm số từ đến hạn.
- Trong flashcard: sau khi lật thẻ, hiện 2–4 nút đánh giá.
- Một chế độ ôn dùng lại chính các dạng bài kiểm tra (trắc nghiệm, điền từ) để gợi nhớ chủ động.

---

### 4.4. Sổ từ sai — Mistake Bank (Pha 1)

- Tự động thêm từ vào sổ khi trả lời sai ở bất kỳ dạng bài nào (flashcard, bài luyện, checkpoint).
- Mỗi từ ghi `wrongCount` và lần sai gần nhất.
- Trang riêng **"Từ hay sai"** với các bộ lọc: theo chặng, theo số lần sai.
- Nút **"Luyện các từ sai"** tạo bài kiểm tra nhanh 10–20 câu chỉ từ danh sách này.
- Từ ra khỏi sổ sau khi trả lời đúng liên tiếp (ví dụ 3 lần ở các ngày khác nhau).

---

### 4.5. Từ trong ngữ cảnh — câu ví dụ (Pha 3)

- Mỗi từ có **1–2 câu ví dụ** đơn giản, đúng trình độ A1/A2, kèm bản dịch tiếng Việt.
- Hiển thị ở mặt sau flashcard và trong trang Từ Điển.
- Dạng **Điền từ** dùng chính các câu ví dụ: che từ cần điền, người học điền vào chỗ trống. Tốt hơn nhiều so với điền từ theo nghĩa tiếng Việt.
- Có thể phát âm cả câu, không chỉ từ đơn.
- Nên có từ loại (`n`, `v`, `adj`...) và cụm thường đi kèm (collocation) ngắn, ví dụ `make a cake`, `go home`.

**Nguồn dữ liệu:** có thể tự viết, hoặc dùng công cụ hỗ trợ để soạn rồi tự rà soát chất lượng. Cần kiểm tra lại để câu không dùng từ vượt trình độ.

---

### 4.6. Dạng bài Nghe – Gõ (Pha 3)

- Phát âm thanh của từ (hoặc câu ngắn), người học gõ lại chính xác.
- Tận dụng phát âm sẵn có trên flashcard.
- Chấm điểm: đúng hoàn toàn; gợi ý khi sai 1–2 ký tự (báo "gần đúng" nhưng vẫn tính là chưa đúng hoặc đúng một nửa tùy bạn chọn).
- Có nút nghe lại và nghe chậm.
- Thêm dạng này vào checkpoint từ chặng có audio ổn định.

---

### 4.9. Thống kê và trang tiến trình (Pha 4)

Các số liệu hữu ích:
- Số từ theo trạng thái: mới / đang học / đang ôn / đã thuộc.
- Độ chính xác theo chặng và theo dạng bài.
- Danh sách 10 từ hay sai nhất.
- Biểu đồ số từ học/ôn mỗi ngày trong 30 ngày.
- Dự báo: "Với tốc độ hiện tại, bạn sẽ hoàn thành 880 từ vào ngày ...".

Trên bản đồ 10 chặng, mỗi chặng nên hiển thị: % từ đã thuộc, trạng thái checkpoint (chưa mở / đang học / đã hoàn thành), điểm cao nhất.

---


### 4.11. Cải tiến trang Kiểm Tra hiện có

- Thêm tùy chọn **nguồn từ**: "Từ đến hạn ôn", "Từ hay sai", "Chặng đã chọn".
- Cho **trộn nhiều dạng bài** trong một lần làm, không chỉ chọn một dạng.
- Sau mỗi câu, hiển thị ngay đáp án đúng và câu ví dụ thay vì chỉ báo đúng/sai.
- Lưu bài dở dang (đã có hộp thoại xác nhận, nên đảm bảo khôi phục được cả khi tải lại trang).
- Đảm bảo **kết quả bài luyện tập cập nhật `wordProgress`** giống như flashcard.
- Bố cục thân thiện với điện thoại (nút lớn, đủ khoảng cách khi chạm).

---

### 4.12. Cải tiến Flashcard hiện có

- Thêm mặt sau đầy đủ: nghĩa, loại từ, IPA, câu ví dụ.
- Sau khi lật thẻ: nút **Quên / Khó / Được / Dễ** để ghi vào SRS.
- Chế độ **"Thẻ mới"** và **"Thẻ cần ôn"** tách riêng.
- Phím tắt 1–4 cho các nút đánh giá (song song với Space, ◀ ▶, P đang có).
- Nút **đánh dấu sao** cho từ muốn ôn riêng.

---

### 4.13. Placement test và các mở rộng khác (Pha 5)

- **Placement test:** 30–40 câu lấy mẫu từ các chặng theo độ khó tăng dần; dừng sớm khi người học sai liên tiếp. Kết quả gợi ý chặng bắt đầu, và đánh dấu các từ đã đúng là `review` để không phải học lại từ đầu.
- **Hình ảnh** cho từ cụ thể (đồ vật, động vật, hành động). Chỉ dùng ảnh có bản quyền phù hợp.
- **Đoạn đọc/nghe ngắn** cuối mỗi chặng, dùng lại chính các từ vừa học.
- **Chủ đề/nhóm từ** để người học biết từ nào thuộc nhóm nào (thức ăn, gia đình, ...).
- **Chế độ tối**, và khả năng dùng offline cơ bản (PWA) nếu muốn học trên điện thoại khi không có mạng.

---

## 5. Chất lượng, bảo mật và hiệu năng

- **Luật bảo mật cơ sở dữ liệu:** mỗi người chỉ đọc/ghi dữ liệu của chính mình; dữ liệu `words` chỉ đọc; không cho client tự ghi điểm bảng xếp hạng.
- **Đồng bộ nhiều thiết bị:** tiến độ lưu trên máy chủ theo tài khoản, không chỉ `localStorage`. Xử lý xung đột khi hai thiết bị cùng ghi (ưu tiên lần ôn mới hơn).
- **Dữ liệu từ vựng:** kiểm tra trùng từ, thiếu nghĩa, thiếu audio, câu ví dụ sai; nên có một script kiểm tra dữ liệu chạy trước khi triển khai.
- **Truy cập:** kiểm tra độ tương phản, kích thước chữ, dùng được bằng bàn phím.
- **Tốc độ:** tải trước audio của các thẻ kế tiếp; tránh tải cả 880 từ nếu không cần.
- **Ghi lại lỗi:** log lỗi phía client (ví dụ khi phát âm thất bại) để biết từ nào thiếu audio.

---

## 6. Đo lường hiệu quả

Sau khi triển khai, theo dõi để biết cải tiến có tác dụng:

| Chỉ số | Ý nghĩa |
|---|---|
| Tỷ lệ hoàn thành chặng | Người dùng có đi hết lộ trình không |
| Điểm checkpoint lần đầu / sau khi làm lại | Chặng nào quá khó hoặc dữ liệu có vấn đề |
| Tỷ lệ nhớ sau 7 ngày (từ đã ôn đúng ở lần ôn kế tiếp) | SRS có hiệu quả không |
| Số ngày hoạt động mỗi tuần / streak trung bình | Mức độ giữ chân |
| Số từ `mastered` theo thời gian | Tiến bộ thật |
| Từ có `wrongCount` cao | Từ cần sửa nghĩa, ví dụ hoặc thêm hình |

---

## 7. Danh sách việc cần làm (backlog)

### Pha 1 — Nền tảng
- [x] Thiết kế và tạo `wordProgress`, `stages`, `attempts`, `daily`
- [x] Định nghĩa trạng thái từ và quy tắc chuyển trạng thái
- [x] Cho flashcard và bài kiểm tra cùng ghi vào `wordProgress`
- [x] Sổ từ sai + bài "Luyện từ sai"

### Pha 2 — Vòng học cốt lõi
- [x] Checkpoint cuối chặng (ngưỡng 80%, mở khóa chặng kế)
- [x] Màn hình kết quả + ôn lại từ sai
- [x] SRS Leitner + hàng đợi "Nhiệm vụ hôm nay"

### Pha 3 — Chiều sâu học
- [ ] Câu ví dụ và bản dịch cho toàn bộ 880 từ
- [ ] Dạng Điền từ dùng câu ví dụ
- [ ] Dạng Nghe – Gõ

### Pha 4 — Động lực
- [ ] Mục tiêu ngày
- [ ] Trang thống kê tiến trình

### Pha 5 — Mở rộng
- [ ] Ghi âm và so sánh phát âm
- [ ] Đoạn đọc/nghe ngắn cuối chặng

---

## 8. Nếu chỉ làm ba việc đầu tiên

1. **Checkpoint cuối chặng** — tạo mục tiêu rõ ràng và cảm giác hoàn thành.
2. **Sổ từ sai** — tận dụng mọi lỗi sai để ôn đúng chỗ yếu.
3. **Spaced repetition** — biến trang thành hệ thống giúp nhớ lâu thật sự.

Ba việc này phụ thuộc vào Pha 1 (mô hình dữ liệu trạng thái từ), nên cần làm phần nền trước.
