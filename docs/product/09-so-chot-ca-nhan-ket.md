# Sổ chốt ca: nhận két đếm mù và xác nhận sổ

Đề xuất sửa luồng **nhận két đầu ca** và **xác nhận sổ** của Sổ chốt ca (Nhóm 22, `08-should-have.md`). Trạng thái: **đã code** (01/12/2026) theo các đề xuất ở mục 6, thêm hộp hỏi lại khi nhận két và khi chốt két. Cần áp migration `0016_cash_blind_receive` trước khi deploy.

## 1. Hiện trạng

| Việc | Đang chạy |
|---|---|
| Đầu ca | Lấy tự động từ sổ đã chốt gần nhất của quán: tổng thực − phong bì (`latestClosed`, `remainingCash`). Pha chế bấm **"Nhận két · đúng X"** hoặc **Đếm khác** (nhập số đếm và lý do). Chỉ khi chưa có sổ nào mới tự nhập. |
| Bấm nhầm khi nhận | Nhận là ghi ngay, không có hộp hỏi lại, không sửa được đầu ca, không huỷ được. |
| Chốt két | Sửa được trong 10 phút, hoặc khi quản trị bấm **Yêu cầu sửa**. Không xoá được. |
| Ca trước chưa duyệt | Ca sau vẫn nhận theo số ca trước đã chốt, không bị chặn. |
| Xác nhận của quản trị | Chỉ đổi trạng thái thành `confirmed`, ghi người và giờ xác nhận, khoá sổ, báo người chốt. Không ảnh hưởng đầu ca ca sau, lương, phạt hay phong bì. Sau 10 phút nhân viên đã không sửa được, nên khoá thêm không có nhiều tác dụng. |

**Lỗ hổng:**
1. Nhân viên thấy số có sẵn rồi bấm "đúng" mà không đếm thật.
2. Ca trước sửa tổng thực hoặc phong bì sau khi ca sau đã nhận két: đầu ca của ca sau không đổi theo, chuỗi két lệch mà không ai biết.
3. Ca trước quên chốt két: ca sau lấy số của sổ chốt trước đó nữa, tức là số sai, không có cảnh báo.
4. Nhãn "Chờ xác nhận" không nói chờ ai, cũng không ghi hạn sửa. Sổ khớp 0đ vẫn phải chờ bấm xác nhận.

## 2. Nhận két: đếm mù

Pha chế **không thấy** số ca trước để lại. Họ đếm két rồi **nhập một ô tổng** số tiền đếm được, không đếm theo mệnh giá. Chốt két cuối ca vẫn đếm theo mệnh giá như hiện nay.

### Luồng
1. Thẻ ghi "Đếm tiền trong két rồi nhập tổng số", kèm một ô số có dấu chấm ngăn nghìn.
2. Bấm **Nhận két** thì hiện hộp hỏi lại: "Bạn đếm được 990.000đ?".
3. Server so số nhập với số ca trước để lại:
   - **Khớp:** nhận két, báo "Khớp với ca trước".
   - **Lệch lần 1:** không ghi gì, chỉ báo "Chưa khớp với sổ ca trước, đếm lại (còn 1 lần)". Không nói lệch bao nhiêu, cũng không nói dư hay thiếu.
   - **Lệch lần 2:** hiện số lệch ("Thiếu 50.000đ so với Ca sáng · An chốt") và bắt ghi lý do. Nhân viên bấm **Nhận két với số này**. Sổ gắn cờ **Lệch giao ca** và hệ thống gửi thông báo.
4. Sổ sách của ca này tính từ **số đếm thật**, không lấy số ca trước để lại. Code hiện đã làm vậy.

### Giao diện
```
Két tiền                         ○ ○ ○
Đếm tiền trong két rồi nhập tổng số
[            990.000 ] đ
            [ Nhận két ]

⚠ Chưa khớp với sổ ca trước, đếm lại (còn 1 lần)

Thiếu 50.000đ so với Ca sáng · An chốt
Lý do [ ............................ ]
        [ Nhận két với số này ]
```

### Ghi chú cài đặt
- Số lần đếm lệch phải đếm ở **server**, theo nhân viên và ca, để tải lại trang không được thêm lượt. Mỗi lần thử ghi `audit_logs`.
- Không trả số ca trước để lại ra API trước khi nhận két. `getMyCash` bỏ trường `previous.remaining`, `counted` và `envelope`.
- Sổ ca sau lưu `previous_closing_id`, trỏ tới sổ ca trước dùng để đối chiếu. Số lệch giao ca **tính lại khi đọc** từ sổ ca trước, nên ca trước sửa số tiền thì lệch tự hiện ra.
- Cần migration mới (chỉ thêm cột): `previous_closing_id`, số lần thử, cờ lệch giao ca nếu không tính được lúc đọc.

## 3. Các tình huống đi kèm

| Tình huống | Đề xuất |
|---|---|
| Quán chưa có sổ nào trước đó | Nhập tổng như bình thường, không có gì để so |
| Ca trước quên chốt két | Vẫn nhận két. Sổ ghi "Chưa đối chiếu được, ca trước chưa chốt". Khi ca trước chốt muộn thì so lúc đó; lệch thì gắn cờ và báo Quản trị viên. Trang `/app/so-chot-ca` hiện những sổ bị bỏ dở. |
| Ca trước sửa sổ sau khi ca sau đã nhận | Không khoá sổ ca trước. Lệch giao ca tính lại theo `previous_closing_id`. |
| Nhân viên nhập nhầm sau khi đã nhận | Không cho tự sửa đầu ca: đã biết mình lệch rồi mới sửa thì đếm mù mất tác dụng. Quản trị viên sửa được, phải ghi lý do. |
| Nhận nhầm người hoặc nhầm ca | Cho **Huỷ nhận két** trong 10 phút, khi chưa chốt. Huỷ xong người khác đếm lại từ đầu, ghi `audit_logs`. |
| Ca trước đã chốt nhưng chưa được xác nhận | Không chặn ca sau |

## 4. Xác nhận sổ

**Mục đích:** dấu "Quản trị viên đã đối chiếu xong" (so với ảnh POS, xem lý do lệch). Công cụ để can thiệp thật sự là **Yêu cầu sửa**.

**Đề xuất:** chỉ cần xác nhận sổ có lệch.
- Sổ **khớp cả đầu ca lẫn cuối ca** (lệch 0đ, không lệch giao ca): tự chuyển **Đã xác nhận** khi hết 10 phút sửa.
- Sổ **có lệch**: chờ Quản trị viên **Xác nhận** hoặc **Yêu cầu sửa** (bắt buộc ghi chú).
- Đổi nhãn "Chờ xác nhận" thành "Chờ Quản trị viên xác nhận".

Hướng khác: bỏ hẳn bước xác nhận (chỉ giữ Yêu cầu sửa và dấu "Đã xem"), hoặc giữ như cũ nhưng cho xác nhận nhiều sổ một lần.

## 5. Giao diện thẻ Két tiền

Thẻ có thanh 3 bước **Nhận · Chốt · Xác nhận**. Mỗi con số nằm một dòng, căn phải. Lệch tô đỏ, khớp tô xanh. Luôn ghi hạn sửa và kết quả của quản lý.

```
Đã nhận, chưa chốt
  Đầu ca (đếm được)              990.000đ
  Bom nhận lúc 10:56 · Khớp với ca trước
  [ Chốt két ]                      Huỷ

Đã chốt
  Đầu ca                         990.000đ
  Sổ sách                      1.250.000đ
  Tổng thực                    1.250.000đ
  Lệch                         [Khớp] xanh
  Chờ Quản trị viên xác nhận
  Sửa được tới 11:13           [ Sửa sổ ]

Bị yêu cầu sửa
  Yêu cầu sửa: "Thiếu ảnh phiếu POS ca chiều"
  [ Sửa sổ ]
```

## 6. Đã chốt

| # | Câu hỏi | Đề xuất |
|---|---|---|
| 1 | Số lần đếm trước khi hiện số lệch | 2 lần |
| 2 | Nhập nhầm sau khi đã nhận két | Chỉ Quản trị viên sửa, có lý do |
| 3 | Lệch giao ca báo cho ai | Quản trị viên và người chốt ca trước |
| 4 | Xác nhận sổ | Chỉ sổ có lệch, sổ khớp tự xác nhận |
| 5 | Huỷ nhận két | Trong 10 phút, khi chưa chốt |

Thêm: nhận két **chỉ nhập tổng**, **không hiện** số ca trước để lại; bấm Nhận két và Chốt két đều có **hộp hỏi lại**.

## 7. Phạm vi sửa dự kiến

- `lib/services/cash.ts`: `receiveCash` (đếm mù, số lần thử, `previous_closing_id`), `getMyCash` (bỏ số ca trước), huỷ nhận két, tự xác nhận sổ khớp.
- `lib/domain/cash.ts`: luật khớp/lệch giao ca, hằng số số lần thử và hạn huỷ.
- `lib/validation/cash.ts`: `cashReceiveSchema` nhận tổng và lý do.
- `lib/db/schema.ts` và migration mới (chỉ thêm).
- `components/employee/CashCard.tsx`, `CashSheet.tsx`; `components/admin/cash/CashPanel.tsx` (cờ lệch giao ca, sổ bỏ dở).
- Test: `lib/domain/cash.test.ts`, `tests/api/cash.test.ts` (khớp, lệch 1 lần, lệch 2 lần, huỷ, ca trước sửa sau khi giao, ca trước chốt muộn), `e2e/flows.spec.ts`; endpoint mới thêm vào `MATRIX`.
- Cập nhật Nhóm 22 trong `08-should-have.md` và `CLAUDE.md`.

## 8. Việc khác còn treo

Ngay sau khi VÀO một ca **ngoài lịch**, thẻ kết quả ghi "Muộn 30 phút". Code có nhánh dành cho ca ngoài lịch để ghi "Ngoài lịch, chờ quản lý duyệt", nhưng ở đây nó không hiện. Chưa tìm hiểu nguyên nhân.
