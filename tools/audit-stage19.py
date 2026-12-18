"""Conservative evidence index; never changes the immutable requirements baseline."""
from pathlib import Path
import csv,json,collections
root=Path(__file__).resolve().parents[1]
# L = local reference evidence for part of group, S = candidate source, B = missing/blocked,
# P = development process/document evidence only. Section evidence is a navigation aid, not a claim for every clause.
rows='''1|PLBB BPP|MIGRATION.md,ARCHITECTURE.md|المصدر القديم والهوية والأيقونة والتوقيع غير متاحة؛ الترحيل وسيط فقط
2|SSLSSB|ARCHITECTURE.md,MOBILE-FOUNDATION.md,DESKTOP-SHELL.md|لا بناء أصلي أو تشغيل أو مثبت Offline مثبت
3|SSSSS|DESKTOP-SHELL.md,MOBILE-FOUNDATION.md|مراجعة مرئية فعلية وتباين واكتمال نظام التصميم
4|SSLS S|DESKTOP-SHELL.md,MOBILE-FOUNDATION.md|تحقق مرئي من جميع العناصر والحركة والتخصيص وعزل HTML
5|SSBS|DESKTOP-SHELL.md,MOBILE-FOUNDATION.md|اختبار الترتيب والتنبيهات والاختصارات الأصلية
6|LLLLL|DESKTOP-SHELL.md,MOBILE-FOUNDATION.md|الأيقونة الأصلية مفقودة؛ اختبار العرض والروابط والتخصيص على الجهازين
7|LLLLS|DESKTOP-LIBRARY.md,MOBILE-STUDY.md|استيراد متعدد ومرفقات واختبارات سياقية وواجهة كاملة
8|SLLLSS|DESKTOP-LIBRARY.md,MOBILE-STUDY.md,MOBILE-INTEGRATION.md|كل الخيارات السياقية ومنع مسارات الإضافة البديلة واختبار الواجهة
9|SLLSSSLL|DESKTOP-LIBRARY.md,MOBILE-STUDY.md|تحديد وخصائص وأوامر فأرة واختصارات وتراجع كامل واختبار الواجهة
10|LLLSL|CORE.md,DESKTOP-LIBRARY.md,MOBILE-STUDY.md|مرفقات واختبارات سياقية وتحكم كامل في النقاط
11|BLLLLLLS|PROTOCOLS.md,DESKTOP-READER.md,MOBILE-STUDY.md,MIGRATION.md|بروتوكول S16 الحقيقي والموارد والعلامات والوقت والترجمة والتتبع اليدوي
12|LPLS|PROTOCOLS.md|قوالب متنوعة واختبار توافق أصلي وثبات الإصدار النهائي
13|SLLLLLL|CORE.md,DESKTOP-READER.md,MOBILE-STUDY.md,LOCAL-SYNC.md|التحديث المرئي الفوري ومزامنة فعلية لجميع الحالات
14|SSSLSB|DESKTOP-READER.md,MOBILE-STUDY.md|تشغيل WebView الأصلي وملء الشاشة واختصارات وتكيف القديم
15|SSSSB|DESKTOP-SHELL.md,DESKTOP-LIBRARY.md,DESKTOP-READER.md|الشجرة واللوحات والفأرة وDPI وتشغيل Windows
16|SLLL|DESKTOP-CALENDAR.md,DESKTOP-INTEGRATION.md,MOBILE-DOMAINS.md|استكمال كل أنواع المواعيد والجدول وواجهة الشهر والأسبوع
17|LLLLLB|DESKTOP-CALENDAR.md,MOBILE-DOMAINS.md,DESKTOP-INTEGRATION.md|تعديل السلسلة الكاملة وجميع عمليات التحديث
18|LLLLL|DESKTOP-CALENDAR.md,MOBILE-DOMAINS.md|مرفقات التحضير والتحضير المسبق والتحقق على الجهازين
19|SSS|DESKTOP-WORKS.md,MOBILE-DOMAINS.md|بحث وفرز كاملان وواجهة الأعمال
20|LLLLLLP|DESKTOP-WORKS.md,VAULT.md,MOBILE-DOMAINS.md|مرفقات الهاتف والتصدير والتعديل والتسليم الميداني
21|LLLLL|DESKTOP-WORKS.md,MOBILE-DOMAINS.md,VAULT.md|مدير ملفات المشروع الكامل والنسخ المسلمة والمزامنة
22|LLLL|DESKTOP-WORKS.md,DESKTOP-PERSONAL.md,MOBILE-DOMAINS.md|تكرار ومهام فرعية ومرفقات وتصنيف وروابط
23|LLLLLB|DESKTOP-PERSONAL.md,MOBILE-DOMAINS.md|المؤقتات والتذكيرات والربط التلقائي وتحديات وإحصائيات موسعة
24|LLLLLLLS|DESKTOP-PERSONAL.md,MOBILE-INTEGRATION.md,PROTOCOLS.md|HTML ومحرر البنك وأنواع أسئلة ووسائط وربط وملء الشاشة
25|LLBBP|PROTOCOLS.md,DESKTOP-PERSONAL.md,MOBILE-INTEGRATION.md|جسر اختبار HTML غير موصول فعليا؛ نتائج مبلّغ عنها وقوالب متنوعة
26|LLLLLL|PROTOCOLS.md,DESKTOP-INTEGRATION.md,MOBILE-INTEGRATION.md|عمليات وأنواع غير مدعومة ومرفقات حزم الهاتف
27|LLLLLL|DESKTOP-INTEGRATION.md,MOBILE-INTEGRATION.md,PROTOCOLS.md|تأكيد التعارضات في UI والتحديثات والفتح من مدير الملفات
28|PPLPP|PROTOCOLS.md,DESKTOP-INTEGRATION.md,MOBILE-INTEGRATION.md|قوالب جميع الأنواع المطبقة وفصل كامل ودليل عمليات متكامل
29|LLLLL|VAULT.md,DESKTOP-WORKS.md,MOBILE-STUDY.md,LOCAL-SYNC.md|محولات التخزين الأصلية والواجهة وفتح وتصدير المرفقات
30|LLLL|DESKTOP-INTEGRATION.md,MOBILE-INTEGRATION.md,DATABASE.md|أرشفة وتصفية وسجل نشاط شامل لجميع النطاقات
31|SSSS|DESKTOP-INTEGRATION.md,MOBILE-INTEGRATION.md|تنظيم واجهة المزيد وأدوات المزامنة والنسخ والحماية
32|LLLLLS|CORE.md,DESKTOP-WORKS.md,DESKTOP-CALENDAR.md,DESKTOP-PERSONAL.md|تغطية كل روابط الوحدات وواجهة حقيقية
33|BLLLLLL|LOCAL-SYNC.md|لا Wi-Fi أو Hotspot فعلي؛ QR وكل النطاقات والربط الأصلي والمزامنة الانتقائية
34|LLBBBL|LOCAL-SYNC.md,VAULT.md|نسخ التعارض وتسليم ومحاضرات وعادات ومهام؛ حل التعارضات
35|BBL|LOCAL-SYNC.md|لا مركز مزامنة أصلي؛ المعلق لا يعتبر نجاحا في المحرك المرجعي
36|LLLB|DESKTOP-INTEGRATION.md,MOBILE-INTEGRATION.md|تصفية كاملة وفهرسة وفتح العنصر وتغطية الأرشيف والبنوك
37|LLLBS|DESKTOP-INTEGRATION.md,DESKTOP-PERSONAL.md,MOBILE-INTEGRATION.md|فترات ورسوم متقدمة ووقت الدراسة وأداء الاختبارات
38|BBL|DESKTOP-CALENDAR.md,MOBILE-DOMAINS.md|إشعارات أصلية غير منفذة وإعدادات الهدوء
39|LLLLB|VAULT.md,DESKTOP-INTEGRATION.md,MIGRATION.md|نسخ هاتف وتشفير وتفعيل الاستعادة وقفل وتراجع شامل
40|SLSLL|PROTOCOLS.md,DESKTOP-READER.md,MOBILE-STUDY.md,MOBILE-INTEGRATION.md|العزل الحقيقي ومراجعة تهديدات ومصادر وإجراءات حساسة
41|LLLLP|ARCHITECTURE.md,DATABASE.md,CORE.md,PROTOCOLS.md|تحقق منصتي البناء وتبعيات التشغيل وتغطية كل الخدمات
42|LLLSB|VAULT.md,LOCAL-SYNC.md,DESKTOP-LIBRARY.md|قياس آلاف العناصر على الأجهزة واستهلاك البطارية وعمليات غير حاجبة
43|SSSS|MOBILE-FOUNDATION.md,MOBILE-STUDY.md,MOBILE-INTEGRATION.md|الأيقونة الأصلية والتجربة الفعلية وكل الأدوات
44|SSSS|DESKTOP-SHELL.md,DESKTOP-READER.md,DESKTOP-WORKS.md|EXE غير مبني وملء شاشة الاختبار والمزامنة وDPI
45|PPPP|ARCHITECTURE.md,PROTOCOLS.md|الأسماء موثقة جزئيا؛ لا يعني اكتمال الوحدات
46|PPPPP|STAGES.md,STATUS.json|البوابات 06–19 مفتوحة؛ تقدم مصدر تابع لا إغلاق كامل للمراحل
47|BLLLBLLP|STAGE18-TESTS.txt,STAGE19-SYNC.txt|قبول الأجهزة والتحديث والمزامنة وواجهة وأداء وأمان فعلي غير منفذ
48|BBPPP P|ARCHITECTURE.md,PROTOCOLS.md,STAGES.md|لا APK أو EXE؛ المصدر والوثائق الحالية ناقصة وليست حزمة نهائية
49|BBBBB|STATUS.json|شروط الاعتماد غير متحققة؛ رفض إصدار نهائي
50|SPBLB|ARCHITECTURE.md,PROTOCOLS.md,STATUS.json|نظامان غير مبنيين؛ كل تفاصيل الوثيقة ملزمة والاستكمال مطلوب
51|PBLLB|MIGRATION.md,ARCHITECTURE.md,STATUS.json|لا توقيع أو هوية قديمة أو ترحيل حقيقي؛ تسليم نهائي محجوب'''
base=json.loads((root/'requirements/requirements.json').read_text())
labels={'L':'partial_local_reference_evidence','S':'candidate_source_unverified','B':'missing_or_blocked','P':'process_or_document_evidence_only'}
# Correct classifications where a broad requirement has a known explicit gap (rather than implying local test of it).
fix={'R06.04':'B','R01.02':'S','R01.03':'L','R04.05':'S','R12.04':'L','R24.07':'P','R25.02':'S','R28.03':'P','R38.03':'L','R47.06':'L','R51.03':'B','R51.04':'L'}
maprows={}
for line in rows.splitlines():
 i,c,e,g=line.split('|'); maprows[int(i)]=(c.replace(' ',''),e.split(','),g)
assert set(maprows)==set(range(1,52))
out=[]
for sec in base['sections']:
 codes,refs,gap=maprows[sec['id']]
 assert len(codes)==len(sec['requirements']),(sec['id'],codes,len(sec['requirements']))
 for ref in refs: assert (root/'docs'/ref).is_file(),ref
 for r,code in zip(sec['requirements'],codes):
  out.append(dict(id=r['id'],section=sec['id'],title=sec['title'],requirement=r['text'],stages=','.join(map(str,sec['stages'])),evidence_class=labels[fix.get(r['id'],code)],section_reference='; '.join('docs/'+x for x in refs),section_open_gap=gap,android_acceptance='not_verified',windows_acceptance='not_verified',product_accepted=False))
assert len(out)==269 and len({r['id'] for r in out})==269
with (root/'docs/REQUIREMENTS-AUDIT.csv').open('w',encoding='utf-8-sig',newline='') as f:
 w=csv.DictWriter(f,fieldnames=list(out[0]));w.writeheader();w.writerows(out)
summary=dict(collections.Counter(r['evidence_class'] for r in out))
(root/'docs/REQUIREMENTS-AUDIT.json').write_text(json.dumps({'scope':'Conservative manual triage; section references and gaps are navigation aids, not proof of every clause. All groups remain unaccepted. No native acceptance evidence.', 'summary':summary,'groups':out},ensure_ascii=False,indent=2)+'\n')
print(summary)
