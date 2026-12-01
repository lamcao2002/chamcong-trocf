# Should Have — Danh sách công việc

Nov 2, 2026 · @Lam Cao

Danh sách này chia phần Should Have trong [lộ trình](../website-analysis/10-development-roadmap.md) thành 35 việc, không chia sprint. Mỗi lần nhờ làm chỉ cần nêu mã, ví dụ "thực hiện SH-01 đến SH-02".

**Thứ tự:** làm theo nhóm từ trên xuống. Nhóm 1–5 không đổi số tiền nên làm được trong lúc quán chạy thử. Nhóm 7 đổi công thức lương nên chờ kỳ đầu khớp bảng tính tay.

**Cỡ việc:** S là sửa vài file; M là một màn hoặc một API mới; L là có migration và đụng nhiều màn.

## Điều kiện trước khi làm

- **MVP chưa xong:** PRD dời mọi thứ ngoài Must Have tới sau khi quán đầu tiên trả lương đúng một kỳ, mà S4-15 đến S4-20 vẫn chưa làm. Nhóm 1–6 có thể làm song song, nhưng không thay thế các việc đó.
- **Đã có sẵn, không làm lại:** thưởng/phạt nhập tay (PAY-05) và bảng công một người (TS-13) đã xong ở MVP.
- **Một việc trùng tên:** "Đăng ký ca" trong EMP-12 và EMP-13 là cùng một luồng, nên gộp thành SH-17.
- **Ngoài danh sách:** "Sắp vào ca" và sparkline thuộc Nice to Have. Chế độ cọ, Xếp theo ngày, huỷ công bố và lịch sử công bố có trong Phase 2 hoặc PRD nhưng không thuộc mục Should Have.

## Nhóm 1 — Nhân sự và xuất dữ liệu

Các việc này giúp quán vào dùng nhanh hơn, không đụng engine hay công thức lương.

| Mã | Việc | Tính năng | Cỡ | Ghi chú |
| --- | --- | --- | --- | --- |
| SH-01 | Thêm hàng loạt: dán "Họ tên, email, vị trí", xem trước, khớp vị trí không dấu, báo lỗi từng dòng | STF-10 | M | Cả lô một transaction, sai một dòng thì không tạo dòng nào; PIN tự sinh chỉ hiện một lần |
| SH-02 | Gửi link cài app: QR, chép và tải QR, tin nhắn mẫu từng người | STF-11 | S | CSDL chỉ lưu PIN băm, nên tin nhắn chỉ kèm PIN ngay sau khi tạo hoặc đặt lại PIN |
| SH-03 | Xuất Excel bảng công theo kỳ | TS-09 | M | Dùng `exceljs` ở server; Quản lý nhóm chỉ xuất người mình quản lý |
| SH-04 | Xuất Excel bảng lương | PAY-09 | S | Cần SH-03; kỳ đã công bố đọc từ bản chụp `payslips`; chỉ quyền thấy lương mới xuất được |
| SH-05 | In phiếu lương hoặc lưu PDF | PAY-08 | S | Dùng CSS in và hộp in của trình duyệt, không thêm thư viện PDF |

## Nhóm 2 — Xếp ca nhanh

| Mã | Việc | Tính năng | Cỡ | Ghi chú |
| --- | --- | --- | --- | --- |
| SH-06 | Chép tuần trước vào lưới chưa lưu, có hộp xác nhận số người và số ca | SCH-09 | S | Chỉ đổi lưới phía client, lưu bằng `PUT /schedule` có sẵn |
| SH-07 | Rải lịch: chọn người, khoảng ngày, nhóm ca theo thứ, xoá ngày ngoài nhóm, bỏ qua lễ | SCH-08 | M | Ghi ngay, tối đa 3 tháng mỗi lần; gọi tính lại một lần cho cả lô |
| SH-08 | Mẫu tuần: lưu tuần đang xem thành mẫu, áp mẫu vào tuần khác | SCH-10 | M | Thêm bảng mẫu tuần; áp mẫu vào lưới chưa lưu như SH-06 |

## Nhóm 3 — Duyệt và Bảng công

| Mã | Việc | Tính năng | Cỡ | Ghi chú |
| --- | --- | --- | --- | --- |
| SH-09 | API duyệt hàng loạt theo đề xuất | INB-08 | M | Dùng chung cho SH-10 và SH-12; một transaction, tính lại một lần; giữ khoá việc nhân viên × ngày × ca × cờ và luật không tự duyệt của mình |
| SH-10 | Hộp việc: chọn nhiều, "Chọn tất cả", nút "Duyệt theo đề xuất · N" | INB-08 | S | Cần SH-09; việc không có đề xuất thì không chọn được |
| SH-11 | Phím tắt J/K/A/E ở Hộp việc | INB | S | Tắt khi đang gõ trong ô nhập hoặc mở drawer |
| SH-12 | Bảng công: chế độ duyệt loạt, chọn mọi ô cần duyệt, "Duyệt N" | TS-08 | M | Cần SH-09 |
| SH-13 | Bảng công: Kỳ lệch và Tự chọn | TS-02, TS-03 | M | Chỉ đổi khoảng ngày xem, không đổi kỳ lương; khoảng ngày có giới hạn để lưới không quá nặng |
| SH-14 | Bảng công Theo tuần: chip tuần, mini-bar trong ô, cột Tuần | TS-05 | M | Dùng lại `readDayRecords`; ẩn nút duyệt loạt như bản gốc |
| SH-15 | Tìm nhanh Ctrl/⌘+K: trang, nhân viên, ngày "15/9" | GEN-01 | M | Lọc theo quyền của người đang xem, không trả nhân viên ngoài phạm vi |

## Nhóm 4 — Đơn và thông báo

Làm SH-16 trước vì các đơn mới đều cần báo kết quả cho nhân viên.

| Mã | Việc | Tính năng | Cỡ | Ghi chú |
| --- | --- | --- | --- | --- |
| SH-16 | Thông báo trong app nhân viên: đơn được duyệt hay từ chối, lịch đổi, phiếu lương mới | EMP-17 | L | Thêm bảng thông báo và số chưa đọc; chưa làm web push |
| SH-17 | App: đăng ký ca tuần sau, lưới ca × ngày, Bạn chọn/Đã gửi/Đã xếp lịch | EMP-12, EMP-13 | L | Thêm loại đơn vào enum; chỉ đăng ký được ca của vị trí mình |
| SH-18 | Xếp ca: banner chờ nhận, "Nhận tất cả", Nhận/Từ chối từng ô, chip trong Hộp việc | SCH-11, SCH-12 | M | Cần SH-17; nhận thì ghi lịch và tính lại trong cùng transaction |
| SH-19 | Đơn Muộn/sớm: loại, ngày, số phút, ca, lý do | EMP-13 | L | Thêm ca kiểm thử T60 trở đi; trước khi có SH-33 thì đơn chỉ gỡ việc khỏi Hộp việc, chưa ảnh hưởng tiền |
| SH-20 | Đơn Đổi ca: ngày nghỉ, ca nghỉ, ngày làm bù, ca làm bù | EMP-13 | L | Duyệt thì sửa lịch cả hai ngày; thêm ca kiểm thử |

## Nhóm 5 — Điều phối

Màn mới `/app/dieu-phoi`, tự làm mới mỗi 60 giây bằng polling. Quản lý nhóm chỉ thấy người mình quản lý.

| Mã | Việc | Tính năng | Cỡ | Ghi chú |
| --- | --- | --- | --- | --- |
| SH-21 | Khung trang, mục menu, API tổng hợp, 4 thẻ số, lọc địa điểm, tự làm mới | LIVE-01, 02, 03 | M | Bỏ thẻ "Sắp vào ca"; chỉ làm mới khi tab đang mở |
| SH-22 | Bản đồ chấm công: vòng địa điểm, marker theo trạng thái, gom cụm | LIVE-04 | M | Dùng lại Leaflet |
| SH-23 | Dòng thời gian ca và drawer ngày công | LIVE-07, 09 | L | Dùng lại `DayDrawer`; ca đêm liền một thanh |
| SH-24 | Cần để ý ngay và nhật ký chấm công 24 giờ | LIVE-05, 08 | S | Dùng lại dữ liệu của SH-21 |

## Nhóm 6 — Chống chấm hộ

Hai tính năng này có thể chặn nhân viên chấm công, nên đều là tuỳ chọn của công ty và mặc định tắt. Cần thử trên iPhone và Android thật trước khi bật cho quán.

| Mã | Việc | Tính năng | Cỡ | Ghi chú |
| --- | --- | --- | --- | --- |
| SH-25 | Kho ảnh: bucket riêng tư, URL ký có hạn, tự xoá theo thời hạn | SET-08 | M | Không để công khai; bản sao lưu ở S4-16 chưa gồm Storage, phải tính riêng |
| SH-26 | Chụp ảnh khi chấm, nén ở máy, xem ảnh trong drawer ngày, bật/tắt theo công ty, vị trí, người | EMP-05, SET-08 | L | Cần SH-25; thêm màn hướng dẫn khi camera bị chặn |
| SH-27 | Gắn thiết bị: mỗi tài khoản một máy, máy khác bị chặn | AUTH-05 | L | Dùng cookie httpOnly do server cấp, không dùng localStorage; Safari và PWA trên iPhone tách kho lưu trữ nên phải gắn trong PWA |
| SH-28 | Mở khoá máy cho một người ở Nhân sự | AUTH-06 | S | Cần SH-27; ghi `audit_logs` |

## Nhóm 7 — Lương nâng cao

Đổi công thức trong lúc đang đối chiếu sẽ làm S4-18 mất ý nghĩa, nên nhóm này chờ kỳ đầu khớp. Mọi khoản tính trong `lib/payroll/compute-pay.ts`; phiếu đã công bố không đổi vì đọc bản chụp.

| Mã | Việc | Tính năng | Cỡ | Ghi chú |
| --- | --- | --- | --- | --- |
| SH-29 | Chốt công thức với bảng lương của quán, viết ca P22 trở đi trước khi code (P19–P21 đã dùng cho SH-36) | POS-03 | S | Làm trước các việc còn lại trong nhóm |
| SH-30 | Bậc lương: danh sách bậc theo vị trí, gán cho nhân viên | POS-03 | L | Thêm bảng bậc; thứ tự ưu tiên: lương riêng → bậc → mức vị trí |
| SH-31 | Phụ cấp 3 kiểu: theo công, cố định tháng, theo tháng chia công | POS-03 | L | Lưu theo vị trí, ghi đè được theo người |
| SH-32 | Thưởng cố định hằng tháng | POS-03 | S | Cần SH-31; chỉ cộng ở kỳ tròn tháng |
| SH-33 | Phạt muộn/sớm theo phút, phạt quên chấm theo lần | POS-03 | M | Phút có đơn SH-19 đã duyệt không bị trừ; xem quyết định về phạt tiền bên dưới |
| SH-34 | BHXH: lương đóng × tỷ lệ, mặc định 10,5% | POS-03 | M | Chỉ áp ở kỳ tròn tháng; có công tắc tắt |
| SH-35 | Hiện khoản mới ở sao kê, "Vì sao ra số này", M4, Excel và phiếu in | POS-03, PAY-04 | M | Cần SH-30 đến SH-34, cùng SH-04 và SH-05 nếu đã làm |

## Nhóm 8 — Nhiều vị trí, xếp theo ca, lịch nháp

Yêu cầu thêm ngày 03/11/2026: một người làm được nhiều vị trí (ví dụ Phục vụ và Pha chế), quản lý chọn vị trí cho từng ca khi xếp, xem lịch theo ca, và lịch tuần sau chỉ tới tay nhân viên khi bấm Công bố.

| Mã | Việc | Cỡ | Ghi chú |
| --- | --- | --- | --- |
| SH-36 | Vị trí phụ của nhân viên, vị trí của từng ca, lương theo vị trí của ca | L | Bảng `employee_positions`, cột `schedule_cells.positions`; ca P19–P21 |
| SH-37 | Lịch nháp: lưu từ ngày mai trở đi vào `schedule_drafts`, Công bố và Bỏ nháp theo tuần | L | Nhận đăng ký ca cũng vào nháp |
| SH-38 | Màn Xếp ca kiểu Theo ca: hàng là ca, ô là người đã xếp và đăng ký chờ nhận | M | Dùng chung ô đang sửa và nút Lưu với kiểu Theo nhân viên |

Quyết định đã chốt:

| Điểm | Quyết định |
| --- | --- |
| Vị trí mặc định khi xếp | Vị trí chính của nhân viên (`employees.position_id`); người chỉ có một vị trí thì không phải chọn |
| Nhân viên đăng ký ca | Như cũ, chỉ chọn ngày × ca, không chọn vị trí |
| Ca được làm, địa điểm chấm | Gộp mọi vị trí của người đó (Ca riêng, Địa điểm riêng vẫn thắng) |
| Lương | Ca nào tính theo mức của vị trí đã xếp cho ca đó, chỉ khi vị trí đó trả theo giờ hoặc theo công. Vị trí chính trả theo tháng thì một mức chung. Lương riêng đặt được cho từng vị trí (`employee_positions.pay_amount`), để trống là theo mức của vị trí |
| % tăng ca | Theo vị trí của ca. Công chuẩn và ngày phép theo vị trí chính |
| Nháp ảnh hưởng tới ai | Chỉ quản lý thấy. Nhân viên, Bảng công, Lương dùng lịch đã công bố. Sửa ô đã công bố cũng thành nháp, lịch cũ giữ hiệu lực tới khi công bố lại |
| Phạm vi Công bố | Tuần đang xem, chỉ người mình quản lý. Mỗi người một thông báo gộp |
| Ô ở kiểu Theo ca | Hiện tên người đã xếp và tên người đăng ký chờ nhận (viền đứt); điện thoại chỉ hiện tên gọi |
| Hôm nay và ngày đã qua | Có hiệu lực ngay, không qua nháp. Đơn Đổi ca đã duyệt ghi thẳng vào lịch thật và bỏ nháp của ô đó |
| Nhận đăng ký ca | Vào nháp, đơn vẫn Chờ (nhân viên thấy "Chờ xếp"), Công bố mới chuyển Đã nhận. Bỏ nháp hoặc gỡ ca khỏi nháp thì đơn quay về chờ nhận. Hộp việc ẩn đơn đã nằm trong nháp |
| Đổi vị trí của ca ngày đã qua | Kỳ lương đã công bố phủ ngày đó chuyển sang "cần công bố lại" |

## Nhóm 9 — Sửa, xoá đơn và giờ mở đăng ký ca

Yêu cầu ngày 04/11/2026. Hằng số ở `lib/domain/request-window.ts`.

| Điểm | Quyết định |
| --- | --- |
| Giờ mở đăng ký ca | 07:00 Thứ Năm tới 07:00 Thứ Bảy hằng tuần, cho tuần kế tiếp; cố định cho mọi quán. Ngoài giờ chỉ xem lưới, không gửi được |
| Sửa, xoá đơn thường | Trong 10 phút từ lúc gửi (sửa không gia hạn), chỉ khi đơn còn Chờ; đã duyệt hoặc từ chối thì khoá ngay. Không đổi được loại đơn |
| Sửa, xoá đăng ký ca | Trong giờ mở đăng ký: bấm ô Chờ để bỏ, chọn ô khác để gửi thêm. Đơn đã được nhận vào nháp vẫn bỏ được, ca đó được gỡ khỏi nháp |
| Xoá | Xoá hẳn khỏi danh sách và Hộp việc; `audit_logs` giữ bản đơn đã xoá |
| Đơn của tôi | Ở tab Tôi |
| Test | `REGISTRATION_ALWAYS_OPEN=1` (chỉ khi `APP_ENV=local`) cho đợt luôn mở, vì test chạy ở giờ bất kỳ |

## Nhóm 10 — Lịch sử đơn cho quản lý

Màn **Đơn từ** (`/app/don-tu`, Quản lý nhóm trở lên): mọi đơn của kỳ lương đang xem, có ngày nằm trong kỳ, của người mình quản lý. Lọc trạng thái, loại đơn, tên. Chi tiết ghi ai gửi lúc nào, ai duyệt hoặc từ chối lúc nào, lý do từ chối; đơn còn chờ duyệt được ngay trong chi tiết. Đơn nhân viên đã xoá không hiện. Quản lý chưa xoá hay huỷ được đơn.

## Nhóm 11 — Pass ca

Thay form Đổi ca (đơn `shift_swap` cũ vẫn giữ trong lịch sử). Loại đơn `shift_pass`, người nhận ở `requests.target_employee_id`; logic ở `lib/services/shift-pass.ts`.

| Điểm | Quyết định |
| --- | --- |
| Ca pass được | Ca của mình trong lịch đã công bố (cả ca cố định), 14 ngày tới, chưa bắt đầu; mỗi ca một đơn đang chờ |
| Người nhận được | Nhân viên đang làm, không phải mình, giờ đó không có ca trùng (kể cả ca đêm hôm trước), làm được vị trí của ca: vị trí chính, vị trí phụ, hoặc vị trí họ "làm thay được" (Vị trí & ca, bảng `position_covers`). Không xét ca được làm của người nhận |
| Duyệt | Người nhận đồng ý là lịch đổi ngay, quản lý không duyệt; giờ người gửi và quản lý của hai người nhận thông báo |
| Vị trí, lương | Ca giữ vị trí cũ; người nhận được trả theo mức của vị trí đó (lương riêng ở vị trí phụ nếu có), trừ khi vị trí chính của họ trả theo tháng |
| Hết hạn | Tới giờ vào ca mà chưa trả lời thì đơn hết hạn (tính lúc đọc), ca vẫn của người gửi |
| Sửa, xoá | Không sửa; xoá trong 10 phút khi còn chờ |
| Sửa ô sau đó | Ca và vị trí đã có sẵn trong ô được giữ khi quản lý sửa ô ở Xếp ca, dù người đó vốn không được xếp ca hay vị trí ấy |

## Quyết định đang để mặc định

Các điểm dưới đây chưa chốt. Việc liên quan sẽ làm theo mặc định, trừ khi bạn đổi lại.

| Điểm | Mặc định | Việc liên quan |
| --- | --- | --- |
| Phạt tiền đi muộn | Mặc định tắt và phải hỏi người am hiểu luật lao động trước khi bật: Điều 127 Bộ luật Lao động 2019 cấm phạt tiền, cắt lương thay cho kỷ luật lao động. Trừ theo thời gian không làm là chuyện khác với phạt | SH-33 |
| "Kỳ tròn tháng" của BHXH và thưởng cố định | Người làm đủ cả kỳ lương; vào hoặc nghỉ giữa kỳ thì không áp | SH-32, SH-34 |
| Thời hạn lưu ảnh chấm công | 90 ngày, báo trước cho nhân viên vì đây là ảnh khuôn mặt | SH-25, SH-26 |
| Đổi ca khi ngày đó đã có lần chấm | Chặn duyệt, quản lý sửa tay | SH-20 |
| Duyệt đơn Muộn/sớm | Ngày đó không còn cờ muộn/sớm, phần vượt quá số phút xin vẫn tính | SH-19 |
| Thuế TNCN | Ngoài phạm vi | SH-34 |

## Quy tắc chung cho mọi việc

- Endpoint ghi mới có `audit_logs`, lọc `company_id`, và có dòng trong `MATRIX` của test quyền.
- Thao tác đổi ngày công gọi tính lại trong cùng transaction; màn đọc ngày công đi qua `readDayRecords`.
- Sửa `schema.ts` thì chạy `npm run db:generate`; migration chỉ thêm.
- Đổi engine hay lương thì thêm ca kiểm thử trước khi code.
- Xong mỗi việc chạy `npm run check`, test API trên build thật, và đánh dấu tiến độ vào `CLAUDE.md`.

## Nhóm 12 — Duyệt loạt ở Bảng công Theo tuần, gồm ca Vắng

Quyết định đã chốt:

- Nút **Duyệt loạt** ở kiểu xem Theo tuần chỉ dành cho **Quản trị viên**; Nhân sự và Quản lý nhóm không thấy nút, gửi ca Vắng qua API bị 403.
- Theo tuần duyệt được mọi việc có đề xuất như Lưới cả kỳ, **thêm ca Vắng**. Lưới cả kỳ giữ như cũ, không duyệt loạt ca Vắng.
- Khi lô có ca Vắng, hộp xác nhận hỏi một lựa chọn áp cho mọi ca Vắng đã chọn:
  - **Xác nhận vắng, 0 công**: ô vẫn là Vắng, hết cần duyệt.
  - **Cho đủ công**: 1 công mỗi ca, như ca đi làm đủ, kể cả ca ghép (T24). Không dùng công kỳ vọng 0,5 của ca ghép: số đó chỉ dành cho phép và lễ.
- Không gửi lựa chọn thì ca Vắng trong lô bị bỏ qua (`skipped`). Duyệt nhầm thì hoàn duyệt ở từng ngày.

Code: `absenceDecision` (`lib/domain/approval.ts`), `approvableItems(row, { absence })`, `bulkApprovalSchema.absence`, `TimesheetView.canBulk`.

## Nhóm 13 — Giao diện Lương mới, Huỷ công bố

Quyết định đã chốt:

- Màn Lương chỉ có kỳ **Tháng** (theo ngày chốt). Không có Kỳ lệch, Tự chọn: Lương, phiếu và công bố luôn theo `companies.cutoff_day`.
- Thanh kỳ (‹ Tháng MM/YYYY ›, Kỳ này), In phiếu cả kỳ và Xuất Excel nằm trên dải header.
- Thẻ kỳ lương ghi giờ và người công bố. Đã công bố thì nút **Công bố lại** luôn hiện; chỉ tô đậm khi số liệu đã đổi.
- **Huỷ công bố** chỉ dành cho Quản trị viên: xoá bản chụp phiếu của kỳ, kỳ về Chưa công bố, nhân viên hết thấy phiếu và nhận thông báo "Phiếu lương đã thu hồi". `audit_logs` (`payroll.unpublish`) giữ số các phiếu vừa xoá. Công bố sau đó là lần công bố mới.
- Danh sách: tìm theo tên hoặc email, lọc vị trí và kiểu lương, sắp xếp theo tên, thực lĩnh, cần xử lý.
- Sao kê có bảng **Từng ngày**. Tắt "Hiện đủ từng ngày" thì chỉ còn ngày có việc: muộn/sớm, OT, cần duyệt, hoặc khác Đủ công, Lễ.

Code: `PayrollBar`, `unpublishPayroll` (`lib/services/payroll.ts`), `getPayStatement().days`.

## Nhóm 14 — Lương giờ tính theo ca, hệ số ca

Quyết định đã chốt (04/11/2026):

- Lương giờ của một ca = **đơn giá giờ × (giờ chuẩn ca × công + giờ OT đã duyệt) × hệ số**. Thực lĩnh = tổng các ca + thưởng − phạt.
- Giờ ca theo giờ chuẩn của ca, không theo phút chấm. OT của lương giờ không nhân % theo loại ngày.
- Hệ số đặt ở **Điều chỉnh khác** khi duyệt công, mặc định 1, từ 0 tới 10, tối đa 2 chữ số thập phân. Hệ số tách riêng với công, không đóng việc cần duyệt.
- Chỉ áp cho ca trả theo giờ; lương tháng, lương công giữ như cũ.
- Ca P04, P08, P10, P11, P15, P19, P20 đổi theo; thêm P22–P24 (`07-sprint-4.md`).

Code: `shiftHours`, `shiftBase`, `PayResult.dayAmounts` (`lib/payroll/compute-pay.ts`), `approvals.pay_factor`, `day_records.pay_factor`, migration `0008_pay_factor`.

## Nhóm 15 — Chi tiết ngày công trên phiếu nhân viên

- Phiếu lương ở app nhân viên có nút **Xem chi tiết N ngày công**: mở bảng mỗi ca một dòng, cột theo thứ tự (đổi 05/11/2026): Ngày, Vị trí, Ca, Tiền ca, Vào, Ra, Trong ca, Muộn / sớm, Hệ số, OT, Ghi chú. Không có cột Công, Sau ca, Ghi nhận. Trên điện thoại bảng cuộn ngang trong khung.
  - **Vị trí** chỉ hiện khi người đó giữ hơn một vị trí; là vị trí của ca theo lịch, ca chưa ghi là vị trí chính.
  - **Tiền ca**, **Hệ số** chỉ hiện với ca trả theo giờ.
  - **OT** là OT đã duyệt, kể cả số âm (trừ giờ); OT chờ lúc công bố không hiện.
  - **Ghi chú** là ghi chú của quản lý khi duyệt công (Điều chỉnh khác).
- Số liệu là **bản chụp lúc công bố** (`payslips.summary.days`), không tính lại, nên khớp tổng phiếu. Phiếu công bố trước khi có tính năng này không có chi tiết, nút ẩn; công bố lại kỳ đó thì có.
- N là số ngày có dòng ngày công trong kỳ, gồm cả ngày Vắng.

Code: `statementDays` (`lib/services/payroll.ts`), `DayTable` dùng chung (`components/admin/payroll/DayTable.tsx`, `compact` cho phiếu), `SlipDays` (`components/employee/PayslipTab.tsx`).

## Nhóm 16 — Giờ OT ở Điều chỉnh khác

Quyết định đã chốt (05/11/2026):

- Ô "Số giờ OT được duyệt" nhập **giờ**, không nhập phút. Có số thập phân (1,5 = 90 phút) và **số âm** (trừ giờ khỏi lương). Lưu thành phút trong `approvals.ot_minutes`, giới hạn ±1440 phút (±24 giờ).
- Mặc định 0. Ca còn OT chờ duyệt thì ô để trống: lưu quyết định khác không vô tình chốt OT bằng 0; gõ 0 mới là không tính OT.
- OT âm đi qua cùng công thức: lương giờ × (giờ ca + giờ OT) × hệ số, nên OT −1,5 giờ trừ 1,5 giờ lương. Sao kê ghi dòng "Trừ giờ". Lương tháng, lương công trừ theo đơn giá giờ, không nhân % OT.

## Nhóm 17 — Công bố, công bố lại, huỷ công bố từng người

Quyết định đã chốt (05/11/2026):

- Màn Lương có **ô tích ở từng dòng** và "Chọn tất cả N người đang hiện" theo bộ lọc. Đã chọn người thì cuối danh sách hiện thanh dính: "Công bố (lại) N người đã chọn", "Huỷ công bố N người" (chỉ Quản trị viên, chỉ người đã có phiếu). Nút ở thẻ kỳ lương vẫn là cả kỳ.
- Sao kê từng người có nút **Công bố phiếu** / **Công bố lại** riêng.
- Công bố một số người: chỉ thay phiếu của họ, phiếu người khác giữ nguyên; chỉ họ nhận thông báo. Huỷ một số người: chỉ thu hồi phiếu của họ; không còn phiếu nào thì kỳ về Chưa công bố.
- **Cần công bố lại tính theo từng người**: so phiếu đã chụp với số tính lúc này (thực lĩnh và từng dòng sao kê). Không thêm cột vào CSDL. Cờ `payroll_periods.stale` vẫn giữ cho Excel và phiếu in: bật khi còn người có phiếu lệch số.
- Thẻ kỳ lương: "Đã công bố 7/10", thêm "2 cần công bố lại". Danh sách có nhãn từng người (Đã công bố, Cần công bố lại, Chưa công bố) và chip lọc "Chưa công bố", "Cần công bố lại" khi kỳ đã có phiếu.
- API: `POST`, `DELETE /payroll/publish?period=` nhận body `{ employeeIds }` (tối đa 500); không gửi body là cả kỳ. Người ngoài phạm vi trả 404, danh sách rỗng 400, huỷ người chưa có phiếu 409.

Code: `publishPayroll(ctx, key, employeeIds)`, `unpublishPayroll(ctx, key, employeeIds)`, `slipStateOf`, `PayrollView.employees[].slip`, `PublishDialog`/`UnpublishButton` prop `picked`.

## Nhóm 18 — Phiếu in và phiếu nhân viên không có "Vì sao ra số này"

Quyết định đã chốt (05/11/2026):

- Phiếu in của quản lý (`/app/in-phieu`) và phiếu ở app nhân viên **không còn các dòng "Vì sao ra số này"** (Lương theo giờ, Tăng ca, Ca hệ số...). Sao kê ở màn Lương của quản lý vẫn giữ.
- Thay vào đó: **Thực lĩnh**, các khoản **thưởng/phạt nhập tay** (nếu có, kèm lý do) và **bảng chi tiết ngày công** cùng cột với phiếu nhân viên (Nhóm 15). Trên giấy bảng co theo khổ, chữ nhỏ lại, không ngắt giữa một dòng.
- Phiếu công bố trước khi có bảng ngày công thì vẫn in và hiện đủ các dòng như cũ, để con số còn có giải thích; công bố lại là có bảng.

## Nhóm 19 — Nút chấm công luôn bấm được, xin quyền vị trí lúc bấm

Quyết định đã chốt (05/11/2026):

- Nút **VÀO CA / RA CA** luôn bấm được, không còn bị mờ khi chưa có vị trí. Chỉ khoá trong lúc đang lấy vị trí hoặc đang gửi.
- Bấm mà chưa có vị trí: app lấy vị trí ngay (`locateOnce`), trình duyệt hiện hộp xin quyền nếu chưa hỏi. Được phép thì chấm luôn trong cùng lần bấm.
- Bị chặn quyền: hộp "Cần bật định vị để chấm công" kèm cách bật trên iPhone và Android. Không lấy được vị trí (GPS tắt, mất tín hiệu): hộp "Không lấy được vị trí". Cả hai trường hợp **không ghi lần chấm**.
- Mở trang: quyền đã cấp thì theo dõi vị trí ngay như cũ (thấy Trong/Ngoài vùng trước khi bấm); chưa hỏi thì không hỏi ngay, ghi "Bấm chấm công, app sẽ xin quyền dùng vị trí". Trình duyệt không có Permissions API thì theo dõi ngay như cũ.
- Linh hoạt mà chưa chọn ca: bấm thì báo "Chọn ca trước khi vào".
- Ngoài vùng vẫn chấm được, chờ quản lý duyệt như cũ.

## Nhóm 20 — Kiểm kê vật dụng và hàng hoá

Quyết định đã chốt (06/11/2026, sửa 07/11/2026):

- **Danh mục** (`/app/kiem-ke` tab Danh mục): quản lý (Quản lý nhóm trở lên) nhập trước mọi món, mỗi món có **loại** (Vật dụng / Nguyên liệu), tên, đơn vị, **số lượng hiện có** (tối đa 2 chữ số lẻ), ghi chú cho nhân viên. Số hiện có là **số chung của quán**: phiếu nào được duyệt cũng cập nhật số này.
- **Phiếu kiểm kê** (tab Phiếu): tên phiếu, **một hoặc nhiều vị trí** dùng phiếu, các món lấy từ danh mục (thêm từng món, "Thêm hết vật dụng / nguyên liệu", bỏ món, đổi thứ tự). Một món nằm được ở nhiều phiếu. Xoá món khỏi danh mục thì món rời mọi phiếu; xoá phiếu thì báo cáo cũ giữ tên phiếu.
- Nhân viên chỉ kiểm kê **khi đang trong ca**: lần chấm cuối trong 18 giờ là VÀO CA. Thấy các phiếu dành cho vị trí của ca đó trên lịch (không ghi thì vị trí chính). **Mỗi phiếu đếm và gửi riêng**, mỗi lần VÀO CA gửi mỗi phiếu một lần; hai người cùng ca thì mỗi người gửi một báo cáo.
- Bảng đếm nhóm món theo loại (vật dụng trước), **thấy số hiện có**, nút "Đủ" điền nhanh. Số đếm khác số hiện có thì dòng **báo đỏ** (Thiếu/Dư bao nhiêu) và **bắt buộc ghi lý do**. Dòng khớp thì không giữ lý do.
- Gửi rồi: **sửa, xoá được trong 10 phút** (`REQUEST_EDIT_MINUTES`) khi còn Chờ duyệt; xoá rồi gửi lại được nếu còn trong ca. Quản lý duyệt hoặc từ chối thì khoá ngay. Quản lý sửa phiếu lúc nhân viên đang đếm thì lúc gửi được báo mở lại.
- Quản lý **Duyệt**: số đếm từng món thành số hiện có mới. **Từ chối**: giữ số cũ. Có ghi chú cho nhân viên, nhân viên nhận thông báo ở chuông. Quản lý nhóm chỉ thấy và duyệt báo cáo của người mình quản lý.
- Báo cáo chụp tên phiếu, vị trí, loại, tên, đơn vị, số hiện có lúc gửi: sửa danh mục hay phiếu về sau không đổi báo cáo cũ. Món bị sửa số sau lúc gửi thì drawer duyệt ghi "Số hiện có đã đổi thành…"; duyệt vẫn ghi đè bằng số đếm.
- Nơi hiện ở app: ô **Kiểm kê** trong sheet Tạo đơn (một phiếu thì mở thẳng, nhiều phiếu thì chọn phiếu; chưa VÀO CA thì nhắc vào ca; vị trí chưa có phiếu thì báo hỏi quản lý), thẻ **Kiểm kê trong ca** ở màn Chấm công, **Kiểm kê của tôi** ở tab Tôi (20 lần gần nhất). Màn quản lý hiện mọi báo cáo chờ và 100 báo cáo đã xử lý gần nhất.
- [Đề xuất, để mặc định] Chưa có: thông báo cho quản lý khi có báo cáo hay đơn kho mới, kiểm kê ngoài ca, duyệt từng dòng, xuất Excel, đơn huỷ/hao hụt riêng.
- **Kho, quầy và đơn kho** (chốt 30/11/2026, `0013_inventory_stock`, `lib/services/inventory-stock.ts`):
  - **Nguyên liệu** có số **Kho** (hàng chưa mở, đơn vị kho: hộp, chai, gói, gam) và số **Quầy** (đang dùng, đơn vị quầy: ml, gam), cùng hệ số 1 đơn vị kho = N đơn vị quầy. **Vật dụng** giữ một số như cũ.
  - **Đơn kho**: Nhập kho (cộng kho), Lấy từ kho (trừ kho, cộng quầy theo hệ số). Nhân viên giữ vị trí **Pha chế** (chính hoặc phụ, theo tên vị trí, hằng số `STOCK_POSITION_NAME`) gửi ở sheet Tạo đơn, chờ Quản lý nhóm trở lên duyệt mới đổi số; quản lý tạo ở tab Đơn kho thì ghi luôn. Lấy quá số ở kho bị chặn. Đơn chờ xoá được trong 10 phút, không sửa. Không bắt phải trong ca.
  - **Kiểm kê** chọn nơi: **Kiểm kho** đếm mọi món (nguyên liệu theo đơn vị kho), lệch là bắt lý do; **Kiểm quầy** chỉ đếm nguyên liệu, số giảm là **Đã dùng** (`used`), chỉ đếm dư mới bắt lý do. Mỗi lần VÀO CA mỗi phiếu gửi một lần cho mỗi nơi; kiểm kho luôn mở.
  - **Số sổ sách** lúc kiểm cộng đơn kho còn chờ của chính người kiểm. **Duyệt kiểm kê cộng trừ phần chênh lệch** (đếm trừ sổ sách lúc gửi), không ghi đè: đơn duyệt chen giữa không mất, không tính hai lần. Đơn bị từ chối sau khi đã kiểm làm lệch một lần, lần kiểm sau sửa.
  - **Lịch sử biến động** (`inventory_moves`, tab Lịch sử): mỗi lần số đổi (nhập kho, lấy từ kho, kiểm kho, kiểm quầy, sửa danh mục) một dòng kèm số sau khi đổi, ai làm, ghi chú; lọc theo món, loại, khoảng ngày; 300 dòng mới nhất.
  - Chuyển dữ liệu cũ: số hiện có của nguyên liệu thành số kho, quầy 0, đơn vị quầy bằng đơn vị cũ, hệ số 1; quản lý sửa đơn vị, hệ số rồi kiểm kho, kiểm quầy lần đầu để chốt số.
- Migration: `0009_inventory` (bản đầu, mỗi vị trí một danh sách) và `0010_inventory_sheets` (danh mục + phiếu). 0010 chuyển dữ liệu cũ: mỗi vị trí có món thành phiếu "Kiểm kê <vị trí>", món cũ thành Vật dụng trong danh mục (quản lý đổi loại nếu là nguyên liệu), báo cáo cũ gắn sang phiếu đó.

## Nhóm 21 — Phạt nhân viên (sẹo / tiền)

Quyết định đã chốt (21/11/2026):

- **Quy định** (`/app/phat` tab Quy định, chỉ Quản trị viên sửa): mỗi quy định quy ra **số sẹo, số tiền hoặc cả hai**, ít nhất một số lớn hơn 0. Sửa quy định không đổi phiếu đã phạt. Xoá quy định đã có phiếu thì chỉ ẩn khỏi danh sách chọn (lưu trữ), chưa dùng thì xoá hẳn.
- **Phạt** (tab Phiếu phạt): Quản lý nhóm phạt người mình quản lý, Nhân sự và Quản trị viên phạt mọi người, không tự phạt mình. Chọn nhân viên, ngày vi phạm (không ở tương lai, tối đa 60 ngày trước), quy định hoặc mục **Khác** (tự ghi lý do). Sẹo và tiền điền sẵn theo quy định, sửa được cho lần đó. **Ghi chú bằng chứng bắt buộc**, ít nhất 10 ký tự; nhân viên đọc được.
- **Sẹo đếm theo kỳ lương** (theo ngày vi phạm, `cutoff_day`), sang kỳ mới về 0. **Ngưỡng cảnh báo** đặt ở Cài đặt (1–99, để trống là tắt). Lần phạt đưa số sẹo lên đủ ngưỡng thì nhân viên nhận thêm một thông báo cảnh báo; trang Phạt gắn nhãn "Đủ ngưỡng". Không tự sinh hậu quả.
- **Tiền phạt chỉ ghi nhận**, không tự trừ lương. Muốn trừ thì quản lý thêm ở Lương → Thưởng/phạt.
- **Huỷ phạt có lý do**: người đã phạt hoặc Quản trị viên. Phiếu giữ lại, gạch ngang kèm lý do, không tính sẹo và tiền. Nhân viên nhận thông báo.
- Nhân viên: thẻ **Phạt** ở tab Tôi: số sẹo / ngưỡng (đỏ khi đủ), tổng tiền, các phiếu kèm bằng chứng và người phạt; chọn được kỳ cũ. Mỗi lần bị phạt có thông báo ở chuông. Nhân viên chỉ xem, không khiếu nại trong app.
- **Gắn chấm công** (chốt thêm 21/11/2026): quy định không gắn loại lỗi; **phiếu** gắn được với một lỗi của một ca: **Muộn**, **Về sớm**, **Quên chấm vào**, **Quên chấm ra** (`attendanceIssues`, `lib/domain/penalties.ts`, đọc ngày công qua `readDayRecords`). Form phạt hiện chấm công của người và ngày đã chọn, chọn một lỗi thì server chụp ca, giờ Vào/Ra và lỗi vào `penalties.evidence`; sửa công sau đó không đổi bằng chứng. Ghi chú vẫn bắt buộc, được điền sẵn dòng chấm công.
  - Muộn/sớm **đã miễn** (đơn Muộn/sớm đã duyệt, quản lý tha muộn) thì không còn lỗi, gắn vào phiếu bị chặn (400).
  - **Quên chấm đã duyệt công vẫn phạt được**: duyệt công chỉ để trả lương; lỗi đọc từ `missing`, engine đếm trước bước duyệt.
  - Mỗi lỗi chỉ một phiếu còn hiệu lực (409); huỷ phiếu thì lỗi hiện lại.
  - Tab Phiếu phạt có mục **Lỗi chấm công chưa xử lý** (kỳ đang xem, tới hôm nay): **Phạt** mở form đã điền sẵn, **Bỏ qua** ẩn lỗi (`penalty_dismissals`), có **Khôi phục**. Không tự phạt. Mỗi quy định một mức, không chia theo số phút.
- **Phạt từ Bảng công** (chốt 22/11/2026): drawer ngày (mở từ ô Theo tuần hoặc Lưới cả kỳ) có nút **Phạt** ở mọi ca, ngày không có ca cũng có một nút. Form Phạt nhân viên dùng chung (`usePenaltyForm`, `components/admin/penalties/PenaltyForm.tsx`), điền sẵn người, ngày và chọn sẵn lỗi chấm công đầu tiên của ca nếu còn phạt được. Drawer liệt kê **Phiếu phạt ngày này** (`GET /penalties/day`), bấm để xem hoặc huỷ. Ô Theo tuần có nhãn **Đã phạt** (×N) khi ngày có phiếu còn hiệu lực. Người không phạt được (chính mình) không thấy nút.
- [Đề xuất, để mặc định] Chưa có: ảnh bằng chứng (cần chỗ lưu file, vd Supabase Storage), xuất Excel, mức phạt tăng theo lần vi phạm, phạt Vắng không phép từ chấm công.
- Migration: `0011_penalties` (bảng `penalty_rules`, `penalties`, cột `companies.scar_threshold`), `0012_penalty_evidence` (cột `penalties.shift_id`, `issue`, `evidence`, bảng `penalty_dismissals`).

## Nhóm 22 — Sổ chốt ca (két tiền ở quầy)

Quyết định đã chốt (30/11/2026), thay sổ giấy "Ca · Đầu ca · Doanh thu · Chi · Tổng · Mệnh giá · Tổng thực":

- **Một két cho cả quán, mỗi ngày mỗi ca một sổ** (`cash_closings`, ca theo lần VÀO CA như kiểm kê). Chỉ nhân viên giữ vị trí **Pha chế** đang trong ca nhận, chốt két; một người chốt cho cả ca.
- **Nhận két** (đếm mù, chốt 01/12/2026, chi tiết `09-so-chot-ca-nhan-ket.md`): pha chế **không thấy** số ca trước để lại, đếm két rồi nhập **một ô tổng**, có hộp hỏi lại trước khi ghi. Server so với **tổng thực − phong bì** của sổ nhận két gần nhất: khớp thì nhận; lệch lần 1 chỉ bảo đếm lại; lệch **lần 2** mới hiện số lệch, chỉ nhận được với số đếm lần cuối kèm **lý do lệch giao ca**, báo Quản trị viên và người chốt ca trước. Ca trước chưa chốt thì nhận luôn, chốt muộn lệch thì báo. Sổ lưu `previous_closing_id`, lệch giao ca tính lại khi đọc. Người nhận **huỷ nhận két** được trong 10 phút khi chưa chốt; nhập nhầm thì **chỉ Quản trị viên sửa đầu ca** (ghi lý do). Sổ tính từ số đếm thật.
- **Chốt két**: doanh thu **tiền mặt** (vào két) và **chuyển khoản** (chỉ ghi nhận), các khoản **chi** (số tiền, lý do), **số tờ 9 mệnh giá** 500.000 → 1.000, **phong bì** (tiền cất riêng, mặc định 0, không vượt tổng thực), ảnh phiếu báo cáo POS (ít nhất 1, tối đa 3), ghi chú. Tự tính **Tổng** = đầu ca + tiền mặt − chi, **Tổng thực** = Σ mệnh giá × số tờ, **Lệch** = tổng thực − tổng, **Còn lại trong két** = tổng thực − phong bì. **Lệch khác 0 bắt buộc ghi chú**, chỉ ghi nhận, không gợi ý phạt.
- **Ảnh POS** (chốt 30/11/2026): lưu ở **Supabase Storage, bucket private `cash-photos`**, gói Free (1 GB). Ảnh **nén trên điện thoại** (cạnh dài 1600 px, JPEG 0,7, khoảng 200 KB) rồi gửi qua `POST /app/cash/photos` lúc bấm Chốt két / Lưu sổ; lần chốt gửi `photoIds`, ảnh của sổ không được chọn bị xoá. Server nhận diện ảnh theo byte đầu (JPEG, PNG, WebP), tối đa 2 MB. Xem bằng **link ký 10 phút**, chỉ Quản trị viên và người chốt.
- **Giữ ảnh 3 tháng** tính từ lúc chốt: cron hằng đêm (`/api/internal/recompute`) xoá file, sổ giữ số liệu và ghi "Ảnh đã xoá theo hạn lưu 3 tháng". Ảnh gửi lên mà không sổ nào chọn thì xoá sau 24 giờ. Ước tính 1 quán khoảng 110 MB lúc nào cũng có.
- Sổ chốt trước khi có nơi lưu chỉ có số ảnh (`photo_count`), hiện "N ảnh chụp trước khi có nơi lưu".
- Máy local và CI không có Supabase thì ảnh lưu vào thư mục `.storage` (`lib/storage/local.ts`), link ký phát qua `/api/internal/files`. Chưa dùng cho ảnh bằng chứng phiếu phạt.
- Chốt két có hộp hỏi lại (tổng thực, lệch, phong bì, để lại két). Sổ **khớp cả đầu ca lẫn cuối ca** tự xác nhận khi hết 10 phút sửa; sổ lệch hoặc chưa đối chiếu được chờ Quản trị viên.
- Người chốt **sửa trong 10 phút**; **chỉ Quản trị viên** xem trang `/app/so-chot-ca`, **Xác nhận** (khoá) hoặc **Yêu cầu sửa** (bắt buộc ghi chú, người chốt sửa rồi gửi lại, kể cả đã hết ca); người chốt nhận thông báo.
- **Phong bì** đang cất tới khi **Quản trị viên bấm Đã thu** (ghi người, giờ thu); tab Phong bì có tổng đang cất.
- Pha chế xem lại **sổ mình nhận két hoặc chốt** ở tab Tôi; lúc nhận ca chỉ thấy số giao két của ca liền trước (tổng thực, phong bì, còn lại, người chốt), không thấy khoản chi, ghi chú.
- Xoá nhân viên thì giữ sổ (sổ tiền của quán), chỉ bỏ tên người.
- Migration: `0014_cash_closings`, `0015_cash_photos`, `0016_cash_blind_receive`.

