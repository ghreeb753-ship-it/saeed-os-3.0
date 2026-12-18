# البناء السحابي عبر GitHub Actions

يحتوي `.github/workflows/ci.yml` على مهمتين:

- `foundation-tests`: يبني TypeScript ويشغّل اختبارات Node وPython على Ubuntu.
- `windows-build`: يستخدم Windows Server 2022، وNode 22 وPython 3.12 و.NET 8، ثم يبني WPF x64 ويشغّل Inno Setup لإنتاج `SAEED-OS-Desktop-3.0-Setup.exe` كـ Artifact.

المخرجات غير موقعة رقميًا. لا تضع مفتاح Windows أو مفتاح Android أو كلمات المرور في المستودع. توقيع الإنتاج يجب أن يتم في بيئة موثوقة يملكها صاحب التطبيق.

نجاح Workflow لا يثبت وحده قبول Windows 10 الفعلي أو اختبار WebView2 أو المزامنة بين جهازين؛ يجب تشغيل اختبارات القبول على جهاز حقيقي قبل إعلان الإصدار النهائي.
