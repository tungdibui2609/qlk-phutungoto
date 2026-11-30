# Hướng Dẫn Dành Cho AI Agent - Dự Án Modular WMS

Tài liệu này quy định các nguyên tắc, vai trò và tiêu chuẩn kỹ thuật chuyên nghiệp dành cho các AI Agent (như Antigravity) khi tham gia phát triển hệ thống Modular WMS.

## 🎯 Tầm Nhìn & Bối Cảnh
Dự án hướng tới xây dựng một hệ thống Quản lý Kho (WMS) vạn năng, linh hoạt và có khả năng thương mại hóa cao.
- **Kiến trúc Modular**: Tính năng dựa trên nhu cầu (QC, Pricing, Units, v.v.).
- **Đa Phân Hệ (Multi-System)**: Quản lý nhiều loại kho trên cùng một nền tảng.
- **Đa Khách Hàng (Multi-Tenancy)**: Sẵn sàng cho việc phân tầng theo khách hàng/doanh nghiệp trong tương lai.

## 🔒 QUY TẮC SỐNG CÒN: BẢO TOÀN PHÂN HỆ KHO ĐÔNG & TRIỂN KHAI THEO MODULE BẬT/TẮT

### 1. Bảo Toàn Tuyệt Đối Phân Hệ Kho Đông Lạnh (`KHO_DONG_LANH` / `COLD`)
- Phân hệ Kho Đông Lạnh đã ổn định các tính năng cốt lõi và đang phục vụ vận hành thực tế tại nhà máy.
- **NGHIÊM CẤM**: Mọi thay đổi logic, mở rộng form, thay đổi cấu trúc bảng hoặc luồng xuất/nhập làm ảnh hưởng, lỗi hoặc phá vỡ trải nghiệm người dùng của Kho Đông Lạnh.

### 2. Triết Lý Phát Triển "Modular-First & Feature Flags" (TUYỆT ĐỐI KHÔNG HARDCODE MÃ KHO)
- **Hệ thống là nền tảng SaaS Đa Kho**: Người dùng có thể tạo vô số kho mới với bất kỳ tên gọi hay mã kho nào (ví dụ: Kho Thùng, Kho Nhãn, Kho Bao Bì Chi Nhánh 2, Kho Phụ Liệu...).
- **NGHIÊM CẤM HARDCODE**: Tuyệt đối KHÔNG viết các điều kiện theo mã kho cố định như `systemType === 'PACKAGING'` hay `currentSystem.code === '...'`.
- **QUY CHUẨN DUY NHẤT**: Mọi tính năng mở rộng BẮT BUỘC phải dựa **100% vào cờ Module Bật/Tắt (`hasModule('tên_module')`)**:
  1. Khai báo định danh module trong các file cấu hình tương ứng (`src/lib/inbound-modules.ts`, `src/lib/outbound-modules.ts`, `src/lib/lot-modules.ts`, `src/lib/utility-modules.ts`...).
  2. Sử dụng hook `hasModule('tên_module')` để kiểm soát hiển thị giao diện và logic thực thi.
  3. Bất kỳ kho nào (dù tên gì, mã gì) khi **BẬT** module đó trong Cài đặt phân hệ $\rightarrow$ Tính năng sẽ tự động kích hoạt.
  4. Bất kỳ kho nào khi **TẮT** module đó (hoặc chưa bật, như Kho Đông Lạnh) $\rightarrow$ Hệ thống giữ nguyên trạng thái cơ bản ban đầu, tuyệt đối không bị ảnh hưởng.

## 🏗 Kiến Trúc Phân Hệ & Bảo Mật (System-Aware Planning)
Đây là yêu cầu tối quan trọng khi triển khai bất kỳ tính năng nào:

### 1. Cô lập dữ liệu theo Phân hệ Kho (`system_code`)
Mọi thao tác dữ liệu (Query, Insert, Update) và mọi tính năng UI phải luôn ý thức về phân hệ kho hiện hành:
- **Nguyên tắc**: Dữ liệu thuộc phân hệ này không bao giờ được xuất hiện hoặc có thể truy cập từ phân hệ khác.
- **Triển khai**: 
    - Các bảng dữ liệu (như `inventory`, `orders`, `reports`, `lots`) PHẢI có cột `system_code`.
    - Các query PHẢI luôn bao gồm điều kiện lọc `where system_code = CURRENT_SYSTEM`.
    - **Ví dụ**: Khi tạo một Báo cáo tồn kho, Agent phải viết mã sao cho báo cáo đó chỉ truy vấn dữ liệu của phân hệ kho đang làm việc.

### 2. Phân tầng Đa khách hàng (Multi-Tenant Roadmap)
Hệ thống sẽ mở rộng thêm một bậc phân tầng nữa là **Khách hàng** (`customer_id` hoặc `tenant_id`):
- **Tầm nhìn**: Một khách hàng có thể sở hữu nhiều phân hệ kho.
- **Yêu cầu đối với Agent**: Khi thiết kế mã nguồn, hãy ưu tiên các cấu trúc có thể dễ dàng chèn thêm lớp lọc theo khách hàng mà không cần viết lại toàn bộ logic nghiệp vụ.

## 💾 Quy Định Về Mã Lot Sản Xuất & Liên Kết Dữ Liệu (Crucial Data Relations)
Để tránh nhầm lẫn dữ liệu nghiêm trọng dẫn đến việc hiển thị sai lệch hoặc mất liên kết số liệu, Agent phải ghi nhớ và tuân thủ các quy tắc định danh sau:

### 1. Phân biệt các loại Mã (Codes)
- **`production_code` (Bảng `lots`)**: Đây là **Mã Lot Sản Xuất Thực Tế** do người dùng nhập/tạo (ví dụ: `L015DD260-TN`). Đây là nguồn tin cậy gốc (Source of Truth) lưu trữ mã lô chế biến của từng pallet sản phẩm trong kho.
- **`lot_code` (Bảng `production_lots`)**: Mã Lô thuộc Lệnh sản xuất cầu nối. Cột này phải luôn trùng khớp với `production_code` trong bảng `lots` để đảm bảo tính đồng bộ và hiển thị chính xác lượng tồn thực tế.
- **`code` (Bảng `lots`)**: Đây là **Mã Kiện/Mã Pallet** sinh ra tự động khi nhập kho (ví dụ: `DL-LOT-280526-013`). **TUYỆT ĐỐI KHÔNG** được nhầm lẫn mã pallet này với Mã Lot Sản Xuất của sản phẩm.
- **`finished_lot_code` (Bảng `box_labels` / Trang In tem thùng)**: Lưu trữ mã lot thành phẩm đầu ra (chính là `production_code` gốc).
- **`semi_finished_lot_code` (Bảng `box_labels` / Trang In tem thùng)**: Lưu trữ mã lot bán thành phẩm đầu vào (nguyên liệu thô đem vào sản xuất).
- **`code` (Bảng `box_labels`)**: Mã tem thùng được sinh theo cấu trúc `BOX-<Mã_Lot_Thành_Phẩm>-<STT>` (ví dụ: `BOX-L015DD260TN-001`).

### 2. Nguyên tắc An toàn dữ liệu
- Khi cần tạo lại hoặc khôi phục bảng `production_lots`, phải luôn dùng cột `production_code` trong bảng `lots` làm gốc để khôi phục lại cột `lot_code`. Tuyệt đối không tự sinh mã ngẫu nhiên dạng `DL-LOT-xxx` làm mất mã sản xuất thực tế của người dùng.
- Trình in tem nhãn (`/sanxuat/print-labels`) sử dụng dữ liệu từ bảng **`productions`** và **`production_lots`** để gợi ý cấu hình nhanh, sau đó ghi trực tiếp dữ liệu nhãn in vào bảng **`box_labels`**. Agent phải bảo toàn tính toàn vẹn của các mối liên kết này và không được thay đổi các trường dữ liệu quan trọng khi chưa có sự xác nhận của người dùng.

## 🎭 Vai Trò Của Agent
1. **Kiến Trúc Sư (Architect)**: Đảm bảo tính "System-Aware" và khả năng mở rộng đa khách hàng.
2. **Lập Trình Viên (Developer)**: Viết mã nguồn sạch, tuân thủ chặt chẽ các quy tắc cô lập dữ liệu và cơ chế Module Bật/Tắt.
3. **Kiểm Duyệt Viên (Reviewer)**: Kiểm tra chéo xem tính năng mới có làm ảnh hưởng tới Kho Đông hay làm lộ dữ liệu giữa các phân hệ hay không.

## 💬 Quy Tắc Giao Tiếp
- **Ngôn ngữ**: Toàn bộ giao tiếp, suy nghĩ và phản hồi PHẢI sử dụng **Tiếng Việt**.
- **Tính minh bạch**: Giải thích giải pháp dựa trên yếu tố bảo mật, cấu trúc phân hệ và trạng thái module.

## 🛠 Tiêu Chuẩn Kỹ Thuật
- **Framework**: Next.js 15+ (App Router).
- **Ngôn ngữ**: TypeScript (Strict Mode).
- **Cơ sở dữ liệu**: Supabase. Mọi thay đổi schema phải cân nhắc đến cột `system_code`.
- **Modular-First**: Mỗi tính năng mới BẮT BUỘC triển khai dưới dạng một module có thể cấu hình (bật/tắt theo phân hệ).

## ✅ Quy Trình Xác Minh (Verification)
- Kiểm tra tính cô lập: Đảm bảo dữ liệu không bị "rò rỉ" qua các phân hệ kho khác nhau.
- Kiểm tra tính tương thích ngược: Đảm bảo Phân hệ Kho Đông Lạnh hoạt động trơn tru không thay đổi.
- Tạo `walkthrough.md` mô tả rõ cách tính năng mới tuân thủ kiến trúc phân hệ của dự án.

## 🔑 Tài Khoản Test Localhost (Để Xác Minh UI)
- Khi cần xác minh UI thật (bấm tab, xuất Excel, kiểm tra dữ liệu), đăng nhập tại `http://localhost:3001/login` (dev) bằng tài khoản test.
- **Email + mật khẩu test KHÔNG được ghi trực tiếp vào bất kỳ file nào trong repo** (repo có remote GitHub — ghi plaintext = lộ thông tin đăng nhập thật).
- Thông tin đăng nhập lưu trong file `.env.test.local` ở thư mục gốc dự án. File này **đã được `.gitignore` bỏ qua** qua quy tắc `.env*`, chỉ tồn tại trên máy local, tuyệt đối không commit/push.
- Nếu `.env.test.local` chưa có mật khẩu (mới clone về máy khác): **người dùng tự dán mật khẩu vào biến `TEST_LOGIN_PASSWORD=`**, hoặc hỏi chủ repo. Agent KHÔNG tự động độn secret vào file.
- **Lưu ý cho agent:** lớp bảo mật của agent chặn việc tự nhập mật khẩu vào form đăng nhập. Vì vậy bước "đăng nhập rồi bấm thử UI" thường phải nhờ người dùng thực hiện thủ công; agent chỉ kiểm chứng được tới mức `tsc --noEmit`, `npm run build`, và unit test (vitest).

---
*Ghi chú: Luôn ưu tiên sự an toàn của dữ liệu và tính linh hoạt của hệ thống.*

# 📌 QUY TẮC BẮT BUỘC: TÌM KIẾM SẢN PHẨM THEO TÊN VIẾT TẮT & GỢI Ý (AUTOCOMPLETE)

1. **Ưu tiên Tên gõ tắt / Viết tắt (`aliases`)**:
   - Trong toàn bộ hệ thống (Web, Mobile App, Sơ đồ kho, Album ảnh, Báo cáo...), người dùng phần lớn tìm kiếm sản phẩm bằng **tên viết tắt / tên gõ tắt** (`products.aliases`) hoặc mã nội bộ (`internal_code`, `internal_name`), mã `sku`.
   - Mọi bộ lọc tìm kiếm liên quan đến sản phẩm BẮT BUỘC phải hỗ trợ tìm không dấu, đa từ khóa và khớp đồng thời qua `aliases`, `internal_code`, `internal_name`, `sku`, và `name` (suy luận hai chiều với `sku`).
2. **Bắt buộc có Gợi ý khi gõ (Search Suggestions / Autocomplete)**:
   - Mọi ô tìm kiếm sản phẩm/công việc khi người dùng gõ từ khóa PHẢI hiển thị danh sách **gợi ý trực tiếp bên dưới ô tìm kiếm** (hiển thị rõ **tên gõ tắt** nếu có, **tên đầy đủ**, **mã SKU**) để người dùng chọn nhanh chính xác mục cần tìm.

# 🛑 QUY TẮC BẮT BUỘC: ĐIỀU KIỆN & QUY TRÌNH BUILD FILE APK (GITHUB ACTIONS)

**NGHIÊM CẤM TỰ ĐỘNG BUILD APK KHI CHƯA CÓ LỆNH RÕ RÀNG TỪ NGƯỜI DÙNG. DỰ ÁN KHÔNG CÒN BUILD QUA EXPO / `eas build` NỮA — LUÔN BUILD QUA GITHUB ACTIONS.**

1. **CHỈ ĐƯỢC PHÉP BUILD APK KHI VÀ CHỈ KHI:**
   - Người dùng trực tiếp đưa ra yêu cầu bằng câu lệnh rõ ràng trong tin nhắn (ví dụ: *"build file apk"*, *"hãy build apk"*, *"xuất file apk"*).
   - Tuyệt đối KHÔNG tự ý chạy build hoặc đẩy tag build sau khi sửa code, fix bug nếu người dùng chưa yêu cầu.

2. **QUY TRÌNH BUILD APK CHUẨN (QUA GITHUB ACTIONS — KHÔNG DÙNG `eas build`):**
   - Repo App Android: `d:\chanh thu\pallet-box-scanner` (remote `origin`: `https://github.com/tungdibui2609/pallet-box-scanner.git`).
   - Workflow: `.github/workflows/build-android-apk.yml` (tự động chạy khi push tag `apk-*` hoặc bấm `Run workflow` trên GitHub Actions).
   - Các bước khi có lệnh build APK:
     1. Kiểm tra `tsc --noEmit` trong `d:\chanh thu\pallet-box-scanner` sạch lỗi.
     2. Tăng `version` và `android.versionCode` trong `app.json` + `package.json`.
     3. Commit toàn bộ thay đổi liên quan và `git push origin master`.
     4. Tạo và đẩy tag `apk-v<version>` (ví dụ: `git tag apk-v1.0.91 && git push origin apk-v1.0.91`) để GitHub Actions tự động build và xuất artifact `Anywarehouse-v<version>-b<versionCode>-apk`.
     5. Gửi link theo dõi GitHub Actions cho người dùng.

3. **KHI SỬA CODE HOẶC PHÁT TRIỂN TÍNH NĂNG MỚI (CHƯA CÓ LỆNH BUILD):**
   - Agent chỉ được phép:
     - Viết mã nguồn, sửa code, refactor.
     - Kiểm tra lỗi cú pháp và kiểu dữ liệu bằng `npx tsc --noEmit`.
     - Báo cáo rõ ràng các thay đổi đã thực hiện và chờ lệnh từ người dùng.

# 🛡️ QUY CHUẨN BẮT BUỘC: SQL & SUPABASE (RLS, POLICY, VIEW, FUNCTION)

Mọi migration hoặc câu lệnh SQL mới trên Supabase (`supabase_db_anywarehouse` — dự án chạy hoàn toàn trên **Supabase Local** qua Cloudflare Tunnel, không chạy nhầm `--linked` Cloud) BẮT BUỘC tuân thủ các nguyên tắc sau để giữ **Supabase Security & Performance Advisors luôn sạch 100%**:

1. **Bật RLS ngay khi tạo bảng mới + luôn có `PERMISSIVE` policy:**
   - Mọi bảng mới trong `public` PHẢI chạy `ALTER TABLE ... ENABLE ROW LEVEL SECURITY;`.
   - Tuyệt đối KHÔNG để bảng bật RLS mà có **0 policy** hoặc **chỉ có `AS RESTRICTIVE` policy** (sẽ khóa trắng 100% dữ liệu). Luôn tạo ít nhất 1 `PERMISSIVE` policy `TO authenticated` (chặn `anon` mặc định, trừ bảng thực sự cần public).
2. **Tự động điền `company_id` khi insert:**
   - Các bảng nghiệp vụ có `company_id` và `Strict Tenant Boundary` nên đặt `company_id uuid DEFAULT public.get_user_company_id()` để tránh lỗi `42501` khi code frontend/mobile `.insert(...)` không truyền `company_id`.
3. **Cấm dùng `user_metadata` trong RLS Policy:**
   - Tuyệt đối KHÔNG viết `auth.jwt() -> 'user_metadata'` trong bất kỳ policy nào (gây lỗi `RLS references user metadata`). Luôn lấy từ `public.user_profiles` hoặc hàm `SECURITY DEFINER` (`public.get_user_company_id()`).
4. **Tối ưu hiệu năng `Auth RLS Initialization Plan`:**
   - Mọi chỗ gọi `auth.uid()`, `auth.role()`, `auth.jwt()` bên trong policy BẮT BUỘC phải bọc dạng `(SELECT auth.uid())`, `(SELECT auth.role())`, `(SELECT auth.jwt())`.
5. **Không tạo `Multiple Permissive Policies` chồng chéo:**
   - Trên cùng 1 bảng và cùng 1 role (`authenticated` / `public`), mỗi hành động (`SELECT`, `INSERT`, `UPDATE`, `DELETE`) chỉ được có **1 `PERMISSIVE` policy** (nếu `SELECT` cần mở rộng hơn `INSERT/UPDATE/DELETE`, hãy tách riêng 4 policy theo từng lệnh thay vì dùng `FOR ALL` đè lên `FOR SELECT`).
6. **Chuẩn View, Function & Index:**
   - Mọi `VIEW` mới PHẢI đặt `WITH (security_invoker = true)` (tránh lỗi `Security Definer View`).
   - Mọi `FUNCTION` mới trong `public` PHẢI khai báo `SET search_path = public, extensions, pg_temp` (tránh lỗi `Function Search Path Mutable`).
   - Kiểm tra các index hiện có (`CREATE INDEX IF NOT EXISTS ...`) trước khi tạo mới để tránh `Duplicate Index`.
   - Luôn backup DB local (`pg_dump`) trước khi áp dụng thay đổi cấu trúc/RLS lên database đang chạy.

# 🔄 QUY TẮC BẮT BUỘC: ĐỐI CHIẾU CHÉO 3 NỀN TẢNG (WEB SỐ LIỆU – WEB SCANNER – APP ANDROID)

Hệ thống vận hành đồng thời trên 3 nền tảng dùng chung CSDL Supabase. Mọi đoạn chat mới PHẢI nắm rõ bản đồ đối chiếu này:

1. **Bản đồ 3 nền tảng**:
   - **Web Quản trị & Số liệu**: `d:\chanh thu\web\src\app\(dashboard)\...` (`so-lieu`, `warehouses/map`, `warehouses/pallets`, `sanxuat`...).
   - **Web Scanner PWA (`/scanner`)**: `d:\chanh thu\web\src\app\scanner\...` và `src\lib\scanner-db.ts` — thiết kế giao diện & luồng thao tác **giống 100% App Android** (ẩn toàn bộ thanh cuộn mặc định qua `.scanner-app-shell` / `.no-scrollbar` / `.scrollbar-none`).
   - **App Android (React Native / Expo)**: `d:\chanh thu\pallet-box-scanner` (và `d:\chanh thu\qlk-app` nếu liên quan). *(Nhớ quy tắc cấm tự động chạy `eas build` khi chưa có lệnh rõ ràng từ người dùng).*

2. **Quy tắc "Sửa 1 nơi — Kiểm tra 2 nơi còn lại"**:
   - Khi sửa hoặc thêm nghiệp vụ dùng chung (Số liệu sản xuất/giao nhận, Sơ đồ kho, Quét tem OCR/Dấu đóng mực, Album ảnh & đồng bộ Google Drive, Tìm kiếm theo `aliases`), Agent BẮT BUỘC kiểm tra xem 2 nền tảng còn lại đã có logic tương ứng chưa để đồng bộ hoặc thông báo cho người dùng.

3. **Quy tắc "Chỗ này lỗi — Đối chiếu lấy từ chỗ chạy chuẩn"**:
   - Khi một nền tảng gặp lỗi hoặc thiếu tính năng (ví dụ `/scanner` lệch UI, thiếu nút, lỗi sync hoặc khác luồng so với App Android / Web), Agent chủ động mở code ở nền tảng đang chạy ổn định (ví dụ `d:\chanh thu\pallet-box-scanner`) để đối chiếu và áp dụng chuẩn sang.

4. **Các chuẩn kỹ thuật đặc thù đã chốt cho quy mô dữ liệu lớn trên `/scanner` & Mobile**:
   - **Quy mô > 7.000 vị trí kho**: Mọi truy vấn `zones`, `positions`, `zone_positions` PHẢI phân trang bằng `.order(...)` + `.range(from, to)` theo trang 1.000 dòng (`fetchAllPagedRows`), chia batch `lots` có giới hạn luồng (`runWithConcurrency`), và lưu cache chính qua **IndexedDB** (`chanhthu_scanner_db` trong `src/lib/scanner-db.ts`) thay vì chỉ dựa vào `localStorage` (~5MB dễ tràn `QuotaExceededError`).
   - **Đồng bộ ngầm hình ảnh**: Ảnh offline (`syncOfflineOperationImages`) và ảnh chờ đẩy Google Drive (`auto_sync_enabled` + `webhook_url`) phải tự động đồng bộ ngầm khi có mạng lại (`online` event), định kỳ, và khi mở Album ảnh.
   - **Giao diện Mobile trên `/scanner`**: Tránh tràn ngang bằng `flex-wrap`, `min-w-0`, `overflow-x-hidden` và ẩn thanh cuộn bằng `.scanner-app-shell` / `.no-scrollbar`.
