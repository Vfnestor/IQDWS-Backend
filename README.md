# IQDWS-Backend
نرم افزار بکند مدیریت کیفیت

## تست تراکنش‌های همگام‌سازی (فاز ۱۲)

### پیش‌نیازها
- Node.js نسخه ۲۰ یا بالاتر و اجرای `npm install`
- MongoDB به صورت **Replica Set**، هم برای محیط اجرا و هم برای تست واقعی تراکنش. روی سرور تکی، تعیین تکلیف عملیات خطای `SYNC_TRANSACTIONS_UNAVAILABLE` (HTTP 503) می‌دهد.

### تست‌های واحد
```
npm test
```
بدون `MONGODB_TEST_URI` تست Integration با وضعیت SKIP رد می‌شود. اگر متغیر تنظیم باشد، همین دستور آن را هم اجرا می‌کند.

### تست Integration

PowerShell:
```
$env:MONGODB_TEST_URI="mongodb://127.0.0.1:27017/?replicaSet=rs0"
node --test tests/integration/phase12-sync-resolve.test.js
```
Linux و macOS:
```
MONGODB_TEST_URI="mongodb://127.0.0.1:27017/?replicaSet=rs0" node --test tests/integration/phase12-sync-resolve.test.js
```

تست‌های واحد رفتار تراکنش را شبیه‌سازی می‌کنند و **جایگزین تست واقعی Rollback نیستند**.

> **هشدار:** فقط از یک MongoDB آزمایشی و مستقل استفاده کنید. تست دیتابیسی با نام تصادفی `iqdws_test_...` می‌سازد و در پایان آن را **حذف** می‌کند. کاربر دیتابیس به مجوز ساخت و حذف دیتابیس نیاز دارد. آدرس Production را در این متغیر قرار ندهید.
