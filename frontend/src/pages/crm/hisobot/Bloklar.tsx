import { ArrowDownRight, ArrowUpRight, CalendarClock, Filter, GraduationCap, Megaphone, MessageSquareWarning, Minus, UsersRound } from 'lucide-react';
import { useState } from 'react';
import { davomiylik, daqiqaFmt, foizFmt, GURUH_HOLATI_NOMI, pulFmt, sonFmt, type DrillSorov, type Hisobot, type Karta, type ManbaQator } from '../../../crm/talim';
import { useT } from '../../../i18n';
import { HisobotJadvali, Son, useDrill, type Ustun } from './umumiy';


// ─── 2.1 KPI ─────────────────────────────────────────────────────────────────

export function KpiBlok({ h, rahbar, onGuruhlar }: { h: Hisobot; rahbar: boolean; onGuruhlar: () => void }) {
  const t = useT();
  const { och } = useDrill();
  const k = h.kpi;
  const v = k.sarf?.valyuta ?? h.manbalar.valyuta;
  const kartalar: { kalit: keyof typeof k.drill | 'boshOrinlar'; nom: string; karta: Karta; fmt: (n: number | null) => string; yaxshi: 'yuqori' | 'past'; drill?: DrillSorov; faqatRahbar?: boolean }[] = [
    { kalit: 'yangiLidlar', nom: 'Yangi lidlar', karta: k.yangiLidlar, fmt: (n) => sonFmt(n), yaxshi: 'yuqori' },
    { kalit: 'probniygaYozilgan', nom: 'Probniyga yozilganlar', karta: k.probniygaYozilgan, fmt: (n) => sonFmt(n), yaxshi: 'yuqori' },
    { kalit: 'probniygaKelgan', nom: 'Probniyga kelganlar', karta: k.probniygaKelgan, fmt: (n) => sonFmt(n), yaxshi: 'yuqori' },
    { kalit: 'tolovQilgan', nom: "To'lov qilganlar", karta: k.tolovQilgan, fmt: (n) => sonFmt(n), yaxshi: 'yuqori' },
    { kalit: 'lidTolov', nom: "Lid → to'lov", karta: k.lidTolov, fmt: foizFmt, yaxshi: 'yuqori', drill: { metrika: 'lid', vaShart: 'tolov' } },
    { kalit: 'probniyTolov', nom: "Probniy → to'lov", karta: k.probniyTolov, fmt: foizFmt, yaxshi: 'yuqori', drill: { metrika: 'keldi', vaShart: 'tolov' } },
    { kalit: 'kechikkan', nom: "Muddati o'tgan qayta aloqalar", karta: k.kechikkan, fmt: (n) => sonFmt(n), yaxshi: 'past' },
    { kalit: 'cpl', nom: 'CPL (1 lid narxi)', karta: k.cpl, fmt: (n) => pulFmt(n, v), yaxshi: 'past', faqatRahbar: true },
    { kalit: 'cac', nom: "CAC (1 o'quvchi narxi)", karta: k.cac, fmt: (n) => pulFmt(n, v), yaxshi: 'past', faqatRahbar: true },
    { kalit: 'boshOrinlar', nom: "Ochiq guruhlarda bo'sh o'rin", karta: k.boshOrinlar, fmt: (n) => sonFmt(n), yaxshi: 'yuqori' },
  ];
  return (
    <section className="lh-kpi" aria-label={t('Asosiy ko‘rsatkichlar')}>
      {kartalar
        .filter((x) => rahbar || !x.faqatRahbar)
        .map((x) => {
          const o = x.karta.ozgarish;
          const holat = o === null || o === 0 ? '' : (o > 0) === (x.yaxshi === 'yuqori') ? 'yaxshi' : 'yomon';
          const drill = x.kalit === 'boshOrinlar' ? null : (x.drill ?? { metrika: k.drill[x.kalit as keyof typeof k.drill]! });
          return (
            <button
              key={x.kalit}
              type="button"
              className="lh-kpi-karta"
              onClick={() => (x.kalit === 'boshOrinlar' ? onGuruhlar() : drill && och(t(x.nom), drill))}
              aria-label={`${t(x.nom)}: ${x.fmt(x.karta.qiymat)}`}
            >
              <span className="lh-kpi-nom">{t(x.nom)}</span>
              <span className="lh-kpi-qiymat">{x.fmt(x.karta.qiymat)}</span>
              {x.karta.oldingi !== null ? (
                <span className={`lh-kpi-farq ${holat}`}>
                  {o === null ? <Minus aria-hidden="true" /> : o > 0 ? <ArrowUpRight aria-hidden="true" /> : o < 0 ? <ArrowDownRight aria-hidden="true" /> : <Minus aria-hidden="true" />}
                  {o === null ? t('oldingi: {v}', { v: x.fmt(x.karta.oldingi) }) : `${o > 0 ? '+' : ''}${sonFmt(o, 1)}% · ${t('oldingi: {v}', { v: x.fmt(x.karta.oldingi) })}`}
                </span>
              ) : (
                <span className="lh-kpi-farq">{x.kalit === 'kechikkan' ? t('hozirgi holat') : x.kalit === 'boshOrinlar' ? t('guruhlar ro‘yxatiga') : ''}</span>
              )}
            </button>
          );
        })}
    </section>
  );
}

// ─── 2.2 Voronka ─────────────────────────────────────────────────────────────

export function VoronkaBlok({ h }: { h: Hisobot }) {
  const t = useT();
  const { och } = useDrill();
  const v = h.voronka;
  const max = Math.max(1, ...v.asosiy.map((x) => x.soni));
  return (
    <section className="card ci-blok keng">
      <div className="ci-blok-bosh">
        <h2>
          <Filter aria-hidden="true" /> {t('Voronka')}
        </h2>
        <p className="lh-izoh">
          {v.rejim === 'kohort'
            ? t('Davrda yaratilgan lidlardan har bosqichga (yoki undan keyingisiga) yetganlar.')
            : t('Davr ichida har bosqichga kirgan lidlar.')}
        </p>
      </div>
      <div className="lh-voronka">
        <div className="lh-vq lh-vq-sarlavha" aria-hidden="true">
          <span>{t('Bosqich')}</span>
          <span />
          <span className="lh-vq-son">{t('Soni')}</span>
          <span className="lh-vq-foiz">{t('Oldingidan')}</span>
          <span className="lh-vq-vaqt">{t('O‘rtacha turdi')}</span>
        </div>
        {v.asosiy.map((s) => (
          <button key={s.stageId} type="button" className="lh-vq" onClick={() => s.soni > 0 && och(s.nomi, s.drill)}>
            <span className="lh-vq-nom" title={s.nomi}>
              {s.nomi}
            </span>
            <span className="lh-vq-trek">
              <span className="lh-vq-bar" style={{ width: `${(s.soni / max) * 100}%`, background: s.rang, display: 'block' }} />
            </span>
            <span className="lh-vq-son">{sonFmt(s.soni)}</span>
            <span className="lh-vq-foiz">{s.konversiya === null ? '' : foizFmt(s.konversiya)}</span>
            <span className="lh-vq-vaqt">{davomiylik(s.ortachaSoat, t)}</span>
          </button>
        ))}
      </div>
      {v.yon.length > 0 && (
        <>
          <p className="lh-izoh">{t('Qaytishlar va yakuniy salbiy holatlar (alohida):')}</p>
          <div className="lh-yon">
            {v.yon.map((s) => (
              <button key={s.stageId} type="button" onClick={() => s.soni > 0 && och(s.nomi, { metrika: 'lid', stageId: s.stageId })} title={t('O‘rtacha turdi: {v}', { v: davomiylik(s.ortachaSoat, t) })}>
                <span className="lh-nuqta" style={{ background: s.rang }} /> {s.nomi} <b>{sonFmt(s.soni)}</b>
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

// ─── 2.3 Operatorlar va sotuvchilar ──────────────────────────────────────────

export function XodimlarBlok({ h }: { h: Hisobot }) {
  const t = useT();
  const { nomlar } = useDrill();
  const [tab, setTab] = useState<'operator' | 'sotuvchi'>('operator');
  type Op = Hisobot['xodimlar']['operatorlar'][number];
  type Sot = Hisobot['xodimlar']['sotuvchilar'][number];
  const son = (sarlavha: string, metrika: DrillSorov['metrika'], kesim: 'operator' | 'sotuvchi') => (r: { seatId: string | null }, q: number) => (
    <Son qiymat={q} sarlavha={`${nomlar.seat(r.seatId)} — ${t(sarlavha)}`} drill={{ metrika, kesimlar: { [kesim]: r.seatId } }} />
  );
  const opUstun: Ustun<Op>[] = [
    { kalit: 'nom', nom: t('Operator'), qiymat: (r) => nomlar.seat(r.seatId), matn: true },
    { kalit: 'lid', nom: t('Biriktirilgan'), qiymat: (r) => r.lid, ong: true, render: (r) => son('Lidlar', 'lid', 'operator')(r, r.lid) },
    { kalit: 'qongiroq', nom: t("Qo'ng'iroq qilingan"), qiymat: (r) => r.qongiroq, ong: true, render: (r) => son("Qo'ng'iroq qilinganlar", 'qongiroq', 'operator')(r, r.qongiroq) },
    { kalit: 'kotarmadi', nom: t("Ko'tarmadi"), qiymat: (r) => r.kotarmadi, ong: true, render: (r) => son("Ko'tarmaganlar", 'kotarmadi', 'operator')(r, r.kotarmadi) },
    { kalit: 'yozildi', nom: t('Probniyga yozildi'), qiymat: (r) => r.yozildi, ong: true, render: (r) => son('Probniyga yozilganlar', 'yozildi', 'operator')(r, r.yozildi) },
    { kalit: 'keldi', nom: t('Tashrif (keldi)'), qiymat: (r) => r.keldi, ong: true, render: (r) => son('Probniyga kelganlar', 'keldi', 'operator')(r, r.keldi) },
    { kalit: 'tolov', nom: t("To'lov"), qiymat: (r) => r.tolov, ong: true, render: (r) => son("To'lov qilganlar", 'tolov', 'operator')(r, r.tolov) },
    { kalit: 'tashrifKonversiya', nom: t('Lid → tashrif'), qiymat: (r) => r.tashrifKonversiya, ong: true, render: (r) => foizFmt(r.tashrifKonversiya) },
    { kalit: 'konversiya', nom: t("Lid → to'lov"), qiymat: (r) => r.konversiya, ong: true, render: (r) => foizFmt(r.konversiya) },
    { kalit: 'javobDaq', nom: t('1-javob (o‘rtacha)'), qiymat: (r) => r.javobDaq, ong: true, render: (r) => daqiqaFmt(r.javobDaq, t) },
    { kalit: 'kechikkan', nom: t("Muddati o'tgan"), qiymat: (r) => r.kechikkan, ong: true, render: (r) => son("Muddati o'tgan qayta aloqalar", 'kechikkan', 'operator')(r, r.kechikkan) },
    { kalit: 'rad', nom: t('Rad + sifatsiz'), qiymat: (r) => r.rad, ong: true },
    { kalit: 'topEtiroz', nom: t("Ko'p e'tiroz"), qiymat: (r) => (r.topEtiroz ? nomlar.variant('etiroz', r.topEtiroz) : null), matn: true },
  ];
  const sotUstun: Ustun<Sot>[] = [
    { kalit: 'nom', nom: t('Sotuvchi'), qiymat: (r) => nomlar.seat(r.seatId), matn: true },
    { kalit: 'keldi', nom: t('Tashriflar'), qiymat: (r) => r.keldi, ong: true, render: (r) => son('Probniyga kelganlar', 'keldi', 'sotuvchi')(r, r.keldi) },
    { kalit: 'darsYozildi', nom: t('1-dars sotildi'), qiymat: (r) => r.darsYozildi, ong: true, render: (r) => son('1-darsga yozilganlar', 'dars_yozildi', 'sotuvchi')(r, r.darsYozildi) },
    { kalit: 'darsKeldi', nom: t('1-darsga keldi'), qiymat: (r) => r.darsKeldi, ong: true, render: (r) => son('1-darsga kelganlar', 'dars_keldi', 'sotuvchi')(r, r.darsKeldi) },
    { kalit: 'tolov', nom: t("To'lov"), qiymat: (r) => r.tolov, ong: true, render: (r) => son("To'lov qilganlar", 'tolov', 'sotuvchi')(r, r.tolov) },
    { kalit: 'probniyKonversiya', nom: t('Tashrif → 1-dars'), qiymat: (r) => r.probniyKonversiya, ong: true, render: (r) => foizFmt(r.probniyKonversiya) },
    { kalit: 'konversiya', nom: t("Tashrif → to'lov"), qiymat: (r) => r.konversiya, ong: true, render: (r) => foizFmt(r.konversiya) },
    { kalit: 'rad', nom: t('Rad'), qiymat: (r) => r.rad, ong: true, render: (r) => son('Rad etganlar', 'rad', 'sotuvchi')(r, r.rad) },
    { kalit: 'topEtiroz', nom: t("Ko'p e'tiroz"), qiymat: (r) => (r.topEtiroz ? nomlar.variant('etiroz', r.topEtiroz) : null), matn: true },
  ];
  return (
    <section className="card ci-blok keng">
      <div className="ci-blok-bosh">
        <h2>
          <UsersRound aria-hidden="true" /> {t('Xodimlar')}
        </h2>
        <div className="lh-kichik-tab tab-qator" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'operator'} className={`tab${tab === 'operator' ? ' active' : ''}`} onClick={() => setTab('operator')}>
            {t('Call operatorlar (1-mas’ul)')}
          </button>
          <button type="button" role="tab" aria-selected={tab === 'sotuvchi'} className={`tab${tab === 'sotuvchi' ? ' active' : ''}`} onClick={() => setTab('sotuvchi')}>
            {t('Sotuvchilar (2-mas’ul)')}
          </button>
        </div>
      </div>
      {tab === 'operator' ? (
        <>
          <p className="lh-izoh">{t('Operator tashrifni sotadi: lid → qo‘ng‘iroq → probniyga yozish → tashrif. 1-javob — lid tushgandan birinchi qo‘ng‘iroq yoki holat o‘zgarishigacha.')}</p>
          <HisobotJadvali fayl={t('Operatorlar')} ustunlar={opUstun} qatorlar={h.xodimlar.operatorlar} boshlangichTartib={{ kalit: 'tolov', osish: false }} />
        </>
      ) : (
        <>
          <p className="lh-izoh">{t('Sotuvchi tashrifda taqdimot qilib probniyni sotadi va lidni to‘lovgacha olib boradi.')}</p>
          <HisobotJadvali fayl={t('Sotuvchilar')} ustunlar={sotUstun} qatorlar={h.xodimlar.sotuvchilar} boshlangichTartib={{ kalit: 'tolov', osish: false }} />
        </>
      )}
    </section>
  );
}

// ─── 2.4 Ustozlar ────────────────────────────────────────────────────────────

export function UstozlarBlok({ h }: { h: Hisobot }) {
  const t = useT();
  const { nomlar } = useDrill();
  type P = Hisobot['ustozlar']['probniy'][number];
  type A = Hisobot['ustozlar']['asosiy'][number];
  const yoqmadi = h.ustozlar.darsYoqmadiVarianti;
  const pU: Ustun<P>[] = [
    { kalit: 'nom', nom: t('Probniy ustoz'), qiymat: (r) => nomlar.seat(r.seatId), matn: true },
    { kalit: 'yozildi', nom: t('Probniylar'), qiymat: (r) => r.yozildi, ong: true, render: (r) => <Son qiymat={r.yozildi} sarlavha={`${nomlar.seat(r.seatId)} — ${t('Probniyga yozilganlar')}`} drill={{ metrika: 'yozildi', kesimlar: { probniy_ustoz: r.seatId } }} /> },
    { kalit: 'keldi', nom: t('Kelganlar'), qiymat: (r) => r.keldi, ong: true, render: (r) => <Son qiymat={r.keldi} sarlavha={`${nomlar.seat(r.seatId)} — ${t('Probniyga kelganlar')}`} drill={{ metrika: 'keldi', kesimlar: { probniy_ustoz: r.seatId } }} /> },
    { kalit: 'darsSotildi', nom: t('1-dars sotildi'), qiymat: (r) => r.darsSotildi, ong: true, render: (r) => <Son qiymat={r.darsSotildi} sarlavha={`${nomlar.seat(r.seatId)} — ${t('1-darsga yozilganlar')}`} drill={{ metrika: 'dars_yozildi', kesimlar: { probniy_ustoz: r.seatId } }} /> },
    { kalit: 'tolov', nom: t("Keyin to'ladi"), qiymat: (r) => r.tolov, ong: true, render: (r) => <Son qiymat={r.tolov} sarlavha={`${nomlar.seat(r.seatId)} — ${t("Probniydan keyin to'laganlar")}`} drill={{ metrika: 'keldi', vaShart: 'tolov', kesimlar: { probniy_ustoz: r.seatId } }} /> },
    { kalit: 'tolovFoiz', nom: t("Probniy → to'lov"), qiymat: (r) => r.tolovFoiz, ong: true, render: (r) => foizFmt(r.tolovFoiz) },
    {
      kalit: 'darsYoqmadi',
      nom: t('«Dars yoqmadi»'),
      qiymat: (r) => r.darsYoqmadi,
      ong: true,
      render: (r) => <Son qiymat={r.darsYoqmadi} sarlavha={`${nomlar.seat(r.seatId)} — ${t('«Dars yoqmadi»')}`} drill={yoqmadi ? { metrika: 'keldi', kesimlar: { probniy_ustoz: r.seatId, etiroz: yoqmadi } } : null} />,
    },
  ];
  const aU: Ustun<A>[] = [
    { kalit: 'nom', nom: t('Asosiy ustoz'), qiymat: (r) => nomlar.seat(r.seatId), matn: true },
    { kalit: 'darsKeldi', nom: t('1-darsga keldi'), qiymat: (r) => r.darsKeldi, ong: true, render: (r) => <Son qiymat={r.darsKeldi} sarlavha={`${nomlar.seat(r.seatId)} — ${t('1-darsga kelganlar')}`} drill={{ metrika: 'dars_keldi', kesimlar: { asosiy_ustoz: r.seatId } }} /> },
    { kalit: 'tolov', nom: t('Kurs sotildi (to‘lov)'), qiymat: (r) => r.tolov, ong: true, render: (r) => <Son qiymat={r.tolov} sarlavha={`${nomlar.seat(r.seatId)} — ${t("To'lov qilganlar")}`} drill={{ metrika: 'tolov', kesimlar: { asosiy_ustoz: r.seatId } }} /> },
    { kalit: 'konversiya', nom: t("1-dars → to'lov"), qiymat: (r) => r.konversiya, ong: true, render: (r) => foizFmt(r.konversiya) },
    { kalit: 'guruhlar', nom: t('Guruhlari'), qiymat: (r) => r.guruhlar, ong: true },
    { kalit: 'oquvchilar', nom: t("O'quvchilar"), qiymat: (r) => r.oquvchilar, ong: true },
    { kalit: 'toldirish', nom: t("To'lganlik"), qiymat: (r) => r.toldirish, ong: true, render: (r) => foizFmt(r.toldirish) },
  ];
  return (
    <section className="card ci-blok keng">
      <div className="ci-blok-bosh">
        <h2>
          <GraduationCap aria-hidden="true" /> {t('Ustozlar')}
        </h2>
      </div>
      <p className="lh-izoh">{t('Probniy ustoz 20 daqiqa individual shug‘ullanib 1-darsni sotadi; asosiy ustoz kursni sotadi.')}</p>
      <HisobotJadvali fayl={t('Probniy ustozlar')} ustunlar={pU} qatorlar={h.ustozlar.probniy} boshlangichTartib={{ kalit: 'tolovFoiz', osish: false }} />
      <HisobotJadvali
        fayl={t('Asosiy ustozlar')}
        ustunlar={aU}
        qatorlar={h.ustozlar.asosiy.filter((r) => r.seatId || r.darsKeldi || r.tolov || r.guruhlar)}
        boshlangichTartib={{ kalit: 'tolov', osish: false }}
      />
    </section>
  );
}

// ─── 2.5 Manba va reklama ────────────────────────────────────────────────────

export function ManbalarBlok({ h, rahbar }: { h: Hisobot; rahbar: boolean }) {
  const t = useT();
  const { nomlar } = useDrill();
  const [tab, setTab] = useState<'manba' | 'kampaniya' | 'adset' | 'reklama'>('manba');
  const m = h.manbalar;
  const qatorlar = tab === 'manba' ? m.manbalar : tab === 'kampaniya' ? m.kampaniyalar : tab === 'adset' ? m.adsetlar : m.reklamalar;
  const kesim = tab;
  const nom = (r: ManbaQator) => (tab === 'manba' ? nomlar.variant('manba', r.kalit) : (r.kalit ?? t('Reklamasiz')));
  const ustunlar: Ustun<ManbaQator>[] = [
    { kalit: 'nom', nom: t(tab === 'manba' ? 'Manba' : tab === 'kampaniya' ? 'Kampaniya' : tab === 'adset' ? 'Adset' : 'Reklama (ad)'), qiymat: nom, matn: true },
    { kalit: 'lid', nom: t('Lidlar'), qiymat: (r) => r.lid, ong: true, render: (r) => <Son qiymat={r.lid} sarlavha={`${nom(r)} — ${t('Lidlar')}`} drill={{ metrika: 'lid', kesimlar: { [kesim]: r.kalit } }} /> },
    { kalit: 'yozildi', nom: t('Probniyga yozildi'), qiymat: (r) => r.yozildi, ong: true, render: (r) => <Son qiymat={r.yozildi} sarlavha={`${nom(r)} — ${t('Probniyga yozilganlar')}`} drill={{ metrika: 'yozildi', kesimlar: { [kesim]: r.kalit } }} /> },
    { kalit: 'keldi', nom: t('Keldi'), qiymat: (r) => r.keldi, ong: true, render: (r) => <Son qiymat={r.keldi} sarlavha={`${nom(r)} — ${t('Probniyga kelganlar')}`} drill={{ metrika: 'keldi', kesimlar: { [kesim]: r.kalit } }} /> },
    { kalit: 'tolov', nom: t("To'lov"), qiymat: (r) => r.tolov, ong: true, render: (r) => <Son qiymat={r.tolov} sarlavha={`${nom(r)} — ${t("To'lov qilganlar")}`} drill={{ metrika: 'tolov', kesimlar: { [kesim]: r.kalit } }} /> },
    { kalit: 'konversiya', nom: t('Konversiya'), qiymat: (r) => r.konversiya, ong: true, render: (r) => foizFmt(r.konversiya) },
    // Sarf faqat reklama darajasida bog'lanadi — manba (qayerdan bildi) bo'yicha sarf yo'q
    ...(rahbar && tab !== 'manba'
      ? ([
          { kalit: 'sarf', nom: t('Sarf'), qiymat: (r) => r.sarf, ong: true, render: (r) => pulFmt(r.sarf, m.valyuta) },
          { kalit: 'cpl', nom: 'CPL', qiymat: (r) => r.cpl, ong: true, render: (r) => pulFmt(r.cpl, m.valyuta) },
          { kalit: 'cac', nom: 'CAC', qiymat: (r) => r.cac, ong: true, render: (r) => pulFmt(r.cac, m.valyuta) },
        ] as Ustun<ManbaQator>[])
      : []),
  ];
  return (
    <section className="card ci-blok keng">
      <div className="ci-blok-bosh">
        <h2>
          <Megaphone aria-hidden="true" /> {t('Manba va reklama')}
        </h2>
        <div className="lh-kichik-tab tab-qator" role="tablist">
          {(['manba', 'kampaniya', 'adset', 'reklama'] as const).map((x) => (
            <button key={x} type="button" role="tab" aria-selected={tab === x} className={`tab${tab === x ? ' active' : ''}`} onClick={() => setTab(x)}>
              {t(x === 'manba' ? 'Manba' : x === 'kampaniya' ? 'Kampaniya' : x === 'adset' ? 'Adset' : 'Reklama')}
            </button>
          ))}
        </div>
      </div>
      {tab === 'reklama' && rahbar && (m.engSamarali || m.engSamarasiz) && (
        <p className="lh-izoh">
          {m.engSamarali && <>🟢 {t('Eng arzon o‘quvchi: {r}', { r: m.engSamarali })} </>}
          {m.engSamarasiz && <>🔴 {t('Eng samarasiz: {r}', { r: m.engSamarasiz })}</>}
        </p>
      )}
      <HisobotJadvali
        key={tab}
        fayl={t('Manba va reklama')}
        ustunlar={ustunlar}
        qatorlar={qatorlar}
        boshlangichTartib={{ kalit: 'lid', osish: false }}
        qatorKlassi={(r) => (tab === 'reklama' && r.kalit && r.kalit === m.engSamarali ? 'lh-qator-yaxshi' : tab === 'reklama' && r.kalit && r.kalit === m.engSamarasiz ? 'lh-qator-yomon' : undefined)}
        bosh={tab === 'manba' ? undefined : t('Reklamadan lid yo‘q. Meta Lead Ads orqali kelgan lidlarda kampaniya va reklama avtomatik yoziladi.')}
      />
      {rahbar && tab !== 'manba' && <p className="lh-izoh">{t('CPL = sarf / shu reklamadan kelgan lidlar; CAC = sarf / shu reklamadan kelib to‘lov qilganlar. Sarf faqat kampaniya filtri bilan toraytiriladi.')}</p>}
    </section>
  );
}

// ─── 2.6 E'tirozlar ──────────────────────────────────────────────────────────

export function EtirozlarBlok({ h }: { h: Hisobot }) {
  const t = useT();
  const { och, nomlar } = useDrill();
  const e = h.etirozlar;
  const [kesim, setKesim] = useState<'kurs' | 'operator'>('kurs');
  const max = Math.max(1, ...e.qatorlar.map((x) => x.soni));
  const kesimlar = [...new Set((kesim === 'kurs' ? e.kursBoyicha : e.operatorBoyicha).map((x) => x.kesim))];
  const matritsa = kesim === 'kurs' ? e.kursBoyicha : e.operatorBoyicha;
  const kesimNomi = (q: string | null) => (kesim === 'kurs' ? nomlar.variant('kurs', q) : nomlar.seat(q));
  return (
    <section className="card ci-blok">
      <div className="ci-blok-bosh">
        <h2>
          <MessageSquareWarning aria-hidden="true" /> {t("E'tirozlar")}
        </h2>
        <span className="yordam">{t('{n} ta lidda', { n: e.jami })}</span>
      </div>
      {e.qatorlar.length === 0 ? (
        <p className="lh-izoh">{t('Bu davrda e’tiroz belgilanmagan. Lid kartasida «E’tiroz sababi» maydonini to‘ldiring.')}</p>
      ) : (
        <>
          <div className="lh-et">
            {e.qatorlar.map((x) => (
              <button key={x.kalit} type="button" className="lh-et-qator" onClick={() => och(nomlar.variant('etiroz', x.kalit), { metrika: 'etirozli', kesimlar: { etiroz: x.kalit } })}>
                <span>{nomlar.variant('etiroz', x.kalit)}</span>
                <span className="lh-et-bar" style={{ width: `${(x.soni / max) * 100}%` }} />
                <b className="ci-ong">{sonFmt(x.soni)}</b>
                <span className="ci-ong yordam">{foizFmt(x.foiz)}</span>
              </button>
            ))}
          </div>
          <div className="lh-kichik-tab tab-qator" role="tablist">
            <button type="button" role="tab" aria-selected={kesim === 'kurs'} className={`tab${kesim === 'kurs' ? ' active' : ''}`} onClick={() => setKesim('kurs')}>
              {t('Kurs kesimida')}
            </button>
            <button type="button" role="tab" aria-selected={kesim === 'operator'} className={`tab${kesim === 'operator' ? ' active' : ''}`} onClick={() => setKesim('operator')}>
              {t('Operator kesimida')}
            </button>
          </div>
          <HisobotJadvali
            key={kesim}
            fayl={t("E'tirozlar")}
            ustunlar={[
              { kalit: 'nom', nom: t("E'tiroz"), qiymat: (r: { kalit: string }) => nomlar.variant('etiroz', r.kalit), matn: true },
              ...kesimlar.map((kq) => ({
                kalit: `k:${kq}`,
                nom: kesimNomi(kq),
                ong: true,
                qiymat: (r: { kalit: string }) => matritsa.find((x) => x.kalit === r.kalit && x.kesim === kq)?.soni ?? 0,
                render: (r: { kalit: string }) => (
                  <Son
                    qiymat={matritsa.find((x) => x.kalit === r.kalit && x.kesim === kq)?.soni ?? 0}
                    sarlavha={`${nomlar.variant('etiroz', r.kalit)} — ${kesimNomi(kq)}`}
                    drill={{ metrika: 'etirozli', kesimlar: { etiroz: r.kalit, [kesim]: kq } }}
                  />
                ),
              })),
            ]}
            qatorlar={e.qatorlar.map((x) => ({ kalit: x.kalit }))}
          />
        </>
      )}
    </section>
  );
}

// ─── 2.7 Guruhlar ────────────────────────────────────────────────────────────

export function GuruhlarBlok({ h, id }: { h: Hisobot; id?: string }) {
  const t = useT();
  const { nomlar } = useDrill();
  type G = Hisobot['guruhlar']['qatorlar'][number];
  const ustunlar: Ustun<G>[] = [
    {
      kalit: 'nomi',
      nom: t('Guruh'),
      qiymat: (r) => r.nomi,
      matn: true,
      render: (r) => (
        <>
          {r.nomi}
          {r.yettiKunda && <span className="lh-belgi tez">{t('7 kun ichida')}</span>}
        </>
      ),
    },
    { kalit: 'kurs', nom: t('Kurs'), qiymat: (r) => nomlar.variant('kurs', r.course) },
    { kalit: 'ustoz', nom: t('Ustoz'), qiymat: (r) => nomlar.seat(r.teacherSeatId) },
    { kalit: 'kunlar', nom: t('Kunlar'), qiymat: (r) => (r.days ? nomlar.variant('kunlar', r.days) : '—') },
    { kalit: 'soat', nom: t('Soat'), qiymat: (r) => (r.time ? nomlar.variant('vaqt', r.time) : '—') },
    { kalit: 'start', nom: t('Boshlanish'), qiymat: (r) => r.startDate },
    { kalit: 'sigim', nom: t("Sig'im"), qiymat: (r) => r.capacity, ong: true },
    { kalit: 'yozilgan', nom: t("Yozilgan (to'lagan)"), qiymat: (r) => r.yozilgan, ong: true, render: (r) => <Son qiymat={r.yozilgan} sarlavha={`${r.nomi} — ${t('Yozilganlar')}`} drill={{ metrika: 'lid', guruh: { id: r.id, tur: 'yozilgan' } }} /> },
    { kalit: 'qiziqqan', nom: t('Qiziqqan'), qiymat: (r) => r.qiziqqan, ong: true, render: (r) => <Son qiymat={r.qiziqqan} sarlavha={`${r.nomi} — ${t('Qiziqqan lidlar')}`} drill={{ metrika: 'lid', guruh: { id: r.id, tur: 'qiziqqan' } }} /> },
    { kalit: 'bosh', nom: t("Bo'sh o'rin"), qiymat: (r) => r.boshOrin, ong: true },
    { kalit: 'holat', nom: t('Holat'), qiymat: (r) => t(GURUH_HOLATI_NOMI[r.holat]), render: (r) => <span className={`lh-belgi ${r.holat}`}>{t(GURUH_HOLATI_NOMI[r.holat])}</span> },
    { kalit: 'masul', nom: t("Mas'ul"), qiymat: (r) => nomlar.seat(r.responsibleSeatId) },
  ];
  const o = h.guruhlar.ochishKerak;
  return (
    <section className="card ci-blok keng" id={id}>
      <div className="ci-blok-bosh">
        <h2>
          <CalendarClock aria-hidden="true" /> {t('Ochilayotgan guruhlar')}
        </h2>
      </div>
      <HisobotJadvali fayl={t('Ochilayotgan guruhlar')} ustunlar={ustunlar} qatorlar={h.guruhlar.qatorlar} bosh={t('Guruh hali yo‘q. «Guruhlar» bo‘limida rahbar ochadi.')} />
      <p className="lh-izoh">{t('Qiziqqan — shu kurs, kunlar va soatga mos, hali to‘lamagan va rad etmagan ochiq lidlar. Sig‘im to‘lsa — «To‘ldi», 2 ta yoki kam o‘rin qolsa — «Kam qoldi».')}</p>
      {o.length > 0 && (
        <>
          <h3 className="ci-kichik-sarlavha">{t('Qaysi guruhni ochish kerak')}</h3>
          <HisobotJadvali
            fayl={t('Ochish kerak bo‘lgan guruhlar')}
            ustunlar={[
              { kalit: 'kurs', nom: t('Kurs'), qiymat: (r: (typeof o)[number]) => nomlar.variant('kurs', r.kurs), matn: true },
              { kalit: 'kunlar', nom: t('Kunlar'), qiymat: (r: (typeof o)[number]) => nomlar.variant('kunlar', r.kunlar) },
              { kalit: 'soat', nom: t('Soat'), qiymat: (r: (typeof o)[number]) => nomlar.variant('vaqt', r.soat) },
              {
                kalit: 'soni',
                nom: t('Qiziqqan lidlar'),
                ong: true,
                qiymat: (r: (typeof o)[number]) => r.soni,
                render: (r: (typeof o)[number]) => (
                  <Son
                    qiymat={r.soni}
                    sarlavha={`${nomlar.variant('kurs', r.kurs)} — ${t('Qiziqqan lidlar')}`}
                    drill={{ metrika: 'ochiq', kesimlar: { kurs: r.kurs, kunlar: r.kunlar, vaqt: r.soat } }}
                  />
                ),
              },
            ]}
            qatorlar={o}
          />
        </>
      )}
    </section>
  );
}

// ─── 2.8 Bugungi ishlar ──────────────────────────────────────────────────────

export function BugungiBlok({ h }: { h: Hisobot }) {
  const t = useT();
  const { nomlar } = useDrill();
  type B = Hisobot['bugungi'][number];
  const son = (r: B, q: number, metrika: DrillSorov['metrika'], sarlavha: string) => (
    <Son qiymat={q} sarlavha={`${nomlar.seat(r.seatId)} — ${t(sarlavha)}`} drill={{ metrika, kesimlar: { masul: r.seatId } }} />
  );
  return (
    <section className="card ci-blok keng">
      <div className="ci-blok-bosh">
        <h2>
          <CalendarClock aria-hidden="true" /> {t('Bugungi ishlar')}
        </h2>
        <span className="yordam">{t('Hozirgi holat — davr filtriga bog‘liq emas')}</span>
      </div>
      <HisobotJadvali
        fayl={t('Bugungi ishlar')}
        ustunlar={[
          { kalit: 'nom', nom: t("Mas'ul"), qiymat: (r: B) => nomlar.seat(r.seatId), matn: true },
          { kalit: 'qongiroq', nom: t("Qo'ng'iroq qilish kerak"), qiymat: (r: B) => r.qongiroq, ong: true, render: (r: B) => son(r, r.qongiroq, 'bugun_qongiroq', "Bugun qo'ng'iroq qilish kerak") },
          { kalit: 'pe', nom: t('Probniyni eslatish'), qiymat: (r: B) => r.probniyEslatish, ong: true, render: (r: B) => son(r, r.probniyEslatish, 'probniy_eslatish', 'Probniyni eslatish kerak') },
          { kalit: 'bp', nom: t('Bugun probniyga keladi'), qiymat: (r: B) => r.bugunProbniy, ong: true, render: (r: B) => son(r, r.bugunProbniy, 'bugun_probniy', 'Bugun probniyga keladi') },
          { kalit: 'de', nom: t('Darsni eslatish'), qiymat: (r: B) => r.darsEslatish, ong: true, render: (r: B) => son(r, r.darsEslatish, 'dars_eslatish', 'Darsni eslatish kerak') },
          { kalit: 'bd', nom: t('Darsga kelishi kerak'), qiymat: (r: B) => r.bugunDars, ong: true, render: (r: B) => son(r, r.bugunDars, 'bugun_dars', 'Darsga kelishi kerak') },
          { kalit: 'kech', nom: t("Muddati o'tgan"), qiymat: (r: B) => r.kechikkan, ong: true, render: (r: B) => son(r, r.kechikkan, 'kechikkan', "Muddati o'tgan qayta aloqalar") },
        ]}
        qatorlar={h.bugungi}
        bosh={t('Bugun bajariladigan ish yo‘q.')}
        boshlangichTartib={{ kalit: 'qongiroq', osish: false }}
      />
    </section>
  );
}

