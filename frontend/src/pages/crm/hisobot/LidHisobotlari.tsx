import { BarChart3, GraduationCap, RotateCcw, Sparkles } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../../../api';
import { useCrm } from '../../../crm/malumot';
import { crmHolatiniQaytaYukla } from '../../../crm/voronkalar';
import { FILTR_KALITLARI, filtrQs, nomlarYasa, useTalimHolat, type DrillSorov, type Filtr, type Hisobot, type MaydonKaliti } from '../../../crm/talim';
import { useT } from '../../../i18n';
import { BugungiBlok, EtirozlarBlok, GuruhlarBlok, KpiBlok, ManbalarBlok, UstozlarBlok, VoronkaBlok, XodimlarBlok } from './Bloklar';
import { MijozYoliBolimi } from './MijozYoli';
import { PivotQuruvchi } from './Pivot';
import { Sozlash } from './Sozlash';
import { DrillCtx, DrillOyna } from './umumiy';
import './lid-hisobot.css';

type Tab = 'panel' | 'cjm' | 'pivot' | 'sozlash';

const DAVRLAR: { k: Filtr['davr']; nom: string }[] = [
  { k: 'bugun', nom: 'Bugun' },
  { k: 'kecha', nom: 'Kecha' },
  { k: 'hafta', nom: 'Shu hafta' },
  { k: 'oy', nom: 'Shu oy' },
  { k: 'otgan_oy', nom: "O'tgan oy" },
  { k: 'ixtiyoriy', nom: 'Ixtiyoriy' },
];

/**
 * LID HISOBOTLARI — bitta sahifadagi boshqaruv paneli (TZ 2.1–2.8), pivot
 * quruvchi va (rahbarga) sozlash. Filtrlar URL'da — havolani ulashsa, aynan
 * shu hisobot ochiladi. Har bir raqam bosilsa — ortidagi lidlar ro'yxati.
 */
export function LidHisobotlari() {
  const { holat: crm, base, seatlar } = useCrm();
  const t = useT();
  const { holat: th, xato: thXato, yukla: thYukla } = useTalimHolat();
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab | null) ?? 'panel';

  const filtr: Filtr = useMemo(() => {
    const f: Filtr = { davr: (params.get('davr') as Filtr['davr']) || 'oy', rejim: (params.get('rejim') as Filtr['rejim']) || 'kohort' };
    for (const k of FILTR_KALITLARI) {
      if (k === 'davr' || k === 'rejim') continue;
      const v = params.get(k);
      if (v) f[k] = v;
    }
    return f;
  }, [params]);
  const filtrQiymati = filtrQs(filtr);

  const filtrniOrnat = useCallback(
    (o: Partial<Filtr>) => {
      const p = new URLSearchParams(params);
      for (const [k, v] of Object.entries(o)) {
        if (v) p.set(k, v);
        else p.delete(k);
      }
      setParams(p, { replace: true });
    },
    [params, setParams],
  );

  const [h, setH] = useState<Hisobot | null>(null);
  const [xato, setXato] = useState<string | null>(null);
  const [band, setBand] = useState(false);
  const [drill, setDrill] = useState<{ sarlavha: string; sorov: DrillSorov } | null>(null);

  useEffect(() => {
    if (!th?.yoqilgan || tab !== 'panel') return;
    if (filtr.davr === 'ixtiyoriy' && (!filtr.dan || !filtr.gacha)) return;
    let bekor = false;
    setBand(true);
    api
      .get<Hisobot>(`${base}/talim/hisobot?${filtrQiymati}`)
      .then((r) => {
        if (!bekor) {
          setH(r);
          setXato(null);
        }
      })
      .catch((e: unknown) => !bekor && setXato(e instanceof ApiError ? t(e.message) : String(e)))
      .finally(() => !bekor && setBand(false));
    return () => {
      bekor = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, filtrQiymati, th?.yoqilgan, tab]);

  const nomlar = useMemo(() => nomlarYasa(crm, seatlar, th, t), [crm, seatlar, th, t]);
  const ctx = useMemo(() => ({ och: (sarlavha: string, sorov: DrillSorov) => setDrill({ sarlavha, sorov }), nomlar }), [nomlar]);

  if (thXato) return <div className="ci-sahifa"><div className="card xato-qator">{thXato}</div></div>;
  if (!th) return <div className="ci-sahifa"><div className="card yuklanmoqda">{t('Yuklanmoqda…')}</div></div>;
  if (!th.yoqilgan) return <Yoqish rahbar={th.rahbar} onYoqildi={async () => (await thYukla(), await crmHolatiniQaytaYukla())} />;

  const rahbar = th.rahbar;
  const variantlar = (kalit: MaydonKaliti) => nomlar.maydon(kalit)?.options ?? [];
  const xodimlar = (rol: 'operator' | 'sotuvchi' | 'ustoz') => {
    const r = th.xodimlar.filter((x) => x.roles.includes(rol));
    return r.length ? r : th.xodimlar.filter((x) => x.isActive);
  };
  const tablar: { k: Tab; nom: string }[] = [
    { k: 'panel', nom: 'Boshqaruv paneli' },
    { k: 'cjm', nom: "Mijoz yo'li (CJM)" },
    { k: 'pivot', nom: 'Pivot hisobot' },
    ...(rahbar ? [{ k: 'sozlash' as Tab, nom: 'Sozlash va sarf' }] : []),
  ];
  const filtrBor = Boolean(filtr.kurs || filtr.operator || filtr.sotuvchi || filtr.ustoz || filtr.manba || filtr.kampaniya || filtr.hudud);
  const select = (kalit: keyof Filtr, nom: string, variant: { id: string; label: string }[]) => (
    <label>
      {t(nom)}
      <select className="input" value={(filtr[kalit] as string | undefined) ?? ''} onChange={(e) => filtrniOrnat({ [kalit]: e.target.value || undefined })}>
        <option value="">{t('Hammasi')}</option>
        {variant.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <DrillCtx.Provider value={ctx}>
      <div className="ci-sahifa">
        <div className="ci-bosh">
          <h1>
            <BarChart3 aria-hidden="true" style={{ width: 22, height: 22, verticalAlign: -3, marginRight: 6 }} />
            {t('Lid hisobotlari')}
          </h1>
          <div className="tab-qator" role="tablist">
            {tablar.map((x) => (
              <button key={x.k} type="button" role="tab" aria-selected={tab === x.k} className={`tab${tab === x.k ? ' active' : ''}`} onClick={() => filtrniOrnat({ tab: x.k === 'panel' ? undefined : x.k } as Partial<Filtr>)}>
                {t(x.nom)}
              </button>
            ))}
          </div>
        </div>

        {tab !== 'sozlash' && (
          <div className="card ci-blok">
            <div className="lh-filtrlar">
              <label>
                {t('Davr')}
                <select className="input" value={filtr.davr} onChange={(e) => filtrniOrnat({ davr: e.target.value as Filtr['davr'] })}>
                  {DAVRLAR.map((d) => (
                    <option key={d.k} value={d.k}>
                      {t(d.nom)}
                    </option>
                  ))}
                </select>
              </label>
              {filtr.davr === 'ixtiyoriy' && (
                <>
                  <label>
                    {t('Dan')}
                    <input className="input lh-sana" type="date" value={filtr.dan ?? ''} onChange={(e) => filtrniOrnat({ dan: e.target.value })} />
                  </label>
                  <label>
                    {t('Gacha')}
                    <input className="input lh-sana" type="date" value={filtr.gacha ?? ''} onChange={(e) => filtrniOrnat({ gacha: e.target.value })} />
                  </label>
                </>
              )}
              <label>
                {t('Sana bo‘yicha')}
                <span className="lh-rejim" role="group">
                  <button type="button" aria-pressed={filtr.rejim === 'kohort'} onClick={() => filtrniOrnat({ rejim: 'kohort' })} title={t('Davrda yaratilgan lidlar va ularning natijasi')}>
                    {t('Lid yaratilgan (kohort)')}
                  </button>
                  <button type="button" aria-pressed={filtr.rejim === 'faollik'} onClick={() => filtrniOrnat({ rejim: 'faollik' })} title={t('Hodisa (probniy, to‘lov…) davr ichida bo‘lganlar')}>
                    {t('Hodisa sanasi (faollik)')}
                  </button>
                </span>
              </label>
              {select('kurs', 'Kurs', variantlar('kurs'))}
              {rahbar && select('operator', 'Operator', xodimlar('operator').map((x) => ({ id: x.id, label: x.name })))}
              {rahbar && select('sotuvchi', 'Sotuvchi', xodimlar('sotuvchi').map((x) => ({ id: x.id, label: x.name })))}
              {rahbar && select('ustoz', 'Ustoz', xodimlar('ustoz').map((x) => ({ id: x.id, label: x.name })))}
              {select('manba', 'Manba', variantlar('manba'))}
              {select('hudud', 'Hudud', variantlar('hudud'))}
              {h && h.manbalar.kampaniyalar.length > 0 && select('kampaniya', 'Kampaniya', [...new Set([...h.manbalar.kampaniyalar.map((x) => x.kalit), filtr.kampaniya].filter(Boolean) as string[])].map((x) => ({ id: x, label: x })))}
              {tab === 'cjm' && (
                <label title={t('Ochiq lid shu kundan ko‘p bir joyda tursa (yoki qayta aloqa muddati o‘tsa) — qotgan hisoblanadi')}>
                  {t('Qotish chegarasi (kun)')}
                  <input className="input lh-sana" type="number" min={1} max={90} value={filtr.qotish ?? '3'} onChange={(e) => filtrniOrnat({ qotish: e.target.value && e.target.value !== '3' ? e.target.value : undefined })} />
                </label>
              )}
              {filtrBor && (
                <button type="button" className="btn ikkinchi kichik lh-filtr-tozala" onClick={() => filtrniOrnat({ kurs: undefined, operator: undefined, sotuvchi: undefined, ustoz: undefined, manba: undefined, kampaniya: undefined, hudud: undefined })}>
                  <RotateCcw aria-hidden="true" width={14} /> {t('Filtrlarni tozalash')}
                </button>
              )}
            </div>
            {h && tab === 'panel' && (
              <p className="lh-davr-matn">
                {t('Davr: {a} — {b}; taqqoslash: {c} — {d} ({tz})', {
                  a: h.davr.dan,
                  b: kunOldin(h.davr.oxiri),
                  c: h.davr.oldinDan,
                  d: kunOldin(h.davr.oldinOxiri),
                  tz: h.tz,
                })}
                {band && ` · ${t('Yangilanmoqda…')}`}
              </p>
            )}
          </div>
        )}

        {tab === 'panel' && (
          <>
            {xato && <div className="card xato-qator">{xato}</div>}
            {!h && !xato && <div className="card yuklanmoqda">{t('Yuklanmoqda…')}</div>}
            {h && (
              <>
                <KpiBlok h={h} rahbar={rahbar} onGuruhlar={() => document.getElementById('lh-guruhlar')?.scrollIntoView({ behavior: 'smooth' })} />
                <div className="lh-tor">
                  <VoronkaBlok h={h} />
                  <BugungiBlok h={h} />
                  <XodimlarBlok h={h} />
                  <UstozlarBlok h={h} />
                  <ManbalarBlok h={h} rahbar={rahbar} />
                  <EtirozlarBlok h={h} />
                  <GuruhlarBlok h={h} id="lh-guruhlar" />
                </div>
              </>
            )}
          </>
        )}
        {tab === 'cjm' && <MijozYoliBolimi filtr={filtr} />}
        {tab === 'pivot' && <PivotQuruvchi filtr={filtr} rahbar={rahbar} onFiltr={filtrniOrnat} />}
        {tab === 'sozlash' && rahbar && <Sozlash th={th} onOzgardi={thYukla} />}
      </div>
      {drill && <DrillOyna sarlavha={drill.sarlavha} sorov={drill.sorov} filtr={filtr} onYop={() => setDrill(null)} />}
    </DrillCtx.Provider>
  );
}

/** `oxiri` (kirmaydigan kun) → oxirgi kiradigan kun. */
function kunOldin(sana: string): string {
  const d = new Date(`${sana}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

function Yoqish({ rahbar, onYoqildi }: { rahbar: boolean; onYoqildi: () => Promise<void> }) {
  const { base } = useCrm();
  const t = useT();
  const [band, setBand] = useState(false);
  const [xato, setXato] = useState<string | null>(null);
  const yoq = async () => {
    setBand(true);
    setXato(null);
    try {
      await api.post(`${base}/talim/yoqish`);
      await onYoqildi();
    } catch (e) {
      setXato(e instanceof ApiError ? t(e.message) : String(e));
    } finally {
      setBand(false);
    }
  };
  return (
    <div className="ci-sahifa">
      <div className="card lh-bosh">
        <GraduationCap aria-hidden="true" />
        <h1 style={{ margin: 0 }}>{t('O‘quv markazi jarayoni va lid hisobotlari')}</h1>
        <p>
          {t('Yoqilganda «O‘quv markazi» voronkasi (Yangi lid → Telefon qilish kerak → … → To‘lov qildi, Ko‘tarmadi, Qayta aloqa, Rad qildi, Sifatsiz lid) va hisobot maydonlari (kurs, manba, yosh, kasb, hudud, o‘qish kunlari va vaqti, e’tiroz) yaratiladi va voronka asosiy bo‘ladi. Mavjud voronka va lidlarga tegilmaydi.')}
        </p>
        {rahbar ? (
          <button type="button" className="btn" disabled={band} onClick={() => void yoq()}>
            <Sparkles aria-hidden="true" /> {band ? t('Yoqilmoqda…') : t('Yoqish')}
          </button>
        ) : (
          <p className="yordam">{t('Modulni rahbar yoqadi.')}</p>
        )}
        {xato && <div className="xato-qator">{xato}</div>}
      </div>
    </div>
  );
}
