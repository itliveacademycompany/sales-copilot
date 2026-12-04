import { Archive, CalendarDays, Check, Pencil, Plus, UsersRound, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../../../api';
import { Oyna } from '../../../crm/Oyna';
import { useCrm } from '../../../crm/malumot';
import { GURUH_HOLATI_NOMI, nomlarYasa, PROBNIY_NATIJA_NOMI, useTalimHolat, type GuruhQator, type Nomlar, type TalimHolat } from '../../../crm/talim';
import { useT } from '../../../i18n';
import { DrillCtx, DrillOyna, HisobotJadvali, Son, type Ustun } from './umumiy';
import './lid-hisobot.css';

/**
 * Guruhlar va probniylar. Guruhni faqat rahbar ochadi va ustoz/sanani
 * belgilaydi; "Kam qoldi"/"To'ldi" — avtomatik. Probniylar — kun bo'yicha
 * jadval: ustoz o'z probniylarida "keldi/kelmadi" va natijani belgilaydi.
 */
export function GuruhlarSahifasi() {
  const { holat: crm, seatlar } = useCrm();
  const t = useT();
  const { holat: th, yukla: thYukla } = useTalimHolat();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'probniylar' ? 'probniylar' : 'guruhlar';
  const nomlar = useMemo(() => nomlarYasa(crm, seatlar, th, t), [crm, seatlar, th, t]);
  const [drill, setDrill] = useState<{ sarlavha: string; sorov: Parameters<typeof DrillOyna>[0]['sorov'] } | null>(null);
  const ctx = useMemo(() => ({ och: (sarlavha: string, sorov: Parameters<typeof DrillOyna>[0]['sorov']) => setDrill({ sarlavha, sorov }), nomlar }), [nomlar]);
  if (!th) return <div className="ci-sahifa"><div className="card yuklanmoqda">{t('Yuklanmoqda…')}</div></div>;
  if (!th.yoqilgan)
    return (
      <div className="ci-sahifa">
        <div className="card lh-bosh">
          <p>{t('Avval «Lid hisobotlari» bo‘limida o‘quv markazi jarayonini yoqing.')}</p>
          <Link className="btn" to="/crm/lid-hisobotlari">
            {t('Lid hisobotlari')}
          </Link>
        </div>
      </div>
    );
  return (
    <DrillCtx.Provider value={ctx}>
      <div className="ci-sahifa">
        <div className="ci-bosh">
          <h1>{t('Guruhlar va probniylar')}</h1>
          <div className="tab-qator" role="tablist">
            <button type="button" role="tab" aria-selected={tab === 'guruhlar'} className={`tab${tab === 'guruhlar' ? ' active' : ''}`} onClick={() => setParams({}, { replace: true })}>
              <UsersRound aria-hidden="true" /> {t('Guruhlar')}
            </button>
            <button type="button" role="tab" aria-selected={tab === 'probniylar'} className={`tab${tab === 'probniylar' ? ' active' : ''}`} onClick={() => setParams({ tab: 'probniylar' }, { replace: true })}>
              <CalendarDays aria-hidden="true" /> {t('Probniylar jadvali')}
            </button>
          </div>
        </div>
        {tab === 'guruhlar' ? <GuruhlarRoyxati th={th} nomlar={nomlar} onOzgardi={thYukla} /> : <ProbniylarJadvali th={th} nomlar={nomlar} />}
      </div>
      {drill && <DrillOyna sarlavha={drill.sarlavha} sorov={drill.sorov} filtr={{ davr: 'oy', rejim: 'kohort' }} onYop={() => setDrill(null)} />}
    </DrillCtx.Provider>
  );
}

function GuruhlarRoyxati({ th, nomlar, onOzgardi }: { th: TalimHolat; nomlar: Nomlar; onOzgardi: () => Promise<void> }) {
  const { base } = useCrm();
  const t = useT();
  const [data, setData] = useState<{ qatorlar: GuruhQator[] } | null>(null);
  const [tahrir, setTahrir] = useState<GuruhQator | 'yangi' | null>(null);
  const yukla = useCallback(async () => setData(await api.get(`${base}/talim/guruhlar`)), [base]);
  useEffect(() => {
    void yukla();
  }, [yukla]);
  const ustunlar: Ustun<GuruhQator>[] = [
    { kalit: 'nomi', nom: t('Guruh'), qiymat: (r) => r.nomi, matn: true, render: (r) => <>{r.nomi}{r.yettiKunda && <span className="lh-belgi tez">{t('7 kun ichida')}</span>}</> },
    { kalit: 'kurs', nom: t('Kurs'), qiymat: (r) => nomlar.variant('kurs', r.course) },
    { kalit: 'ustoz', nom: t('Ustoz'), qiymat: (r) => nomlar.seat(r.teacherSeatId) },
    { kalit: 'kunlar', nom: t('Kunlar'), qiymat: (r) => (r.days ? nomlar.variant('kunlar', r.days) : '—') },
    { kalit: 'soat', nom: t('Soat'), qiymat: (r) => (r.time ? nomlar.variant('vaqt', r.time) : '—') },
    { kalit: 'start', nom: t('Boshlanish'), qiymat: (r) => r.startDate },
    { kalit: 'sigim', nom: t("Sig'im"), qiymat: (r) => r.capacity, ong: true },
    { kalit: 'yozilgan', nom: t('Yozilgan'), qiymat: (r) => r.yozilgan, ong: true, render: (r) => <Son qiymat={r.yozilgan} sarlavha={`${r.nomi} — ${t('Yozilganlar')}`} drill={{ metrika: 'lid', guruh: { id: r.id, tur: 'yozilgan' } }} /> },
    { kalit: 'qiziqqan', nom: t('Qiziqqan'), qiymat: (r) => r.qiziqqan, ong: true, render: (r) => <Son qiymat={r.qiziqqan} sarlavha={`${r.nomi} — ${t('Qiziqqan lidlar')}`} drill={{ metrika: 'lid', guruh: { id: r.id, tur: 'qiziqqan' } }} /> },
    { kalit: 'bosh', nom: t("Bo'sh o'rin"), qiymat: (r) => r.boshOrin, ong: true },
    { kalit: 'holat', nom: t('Holat'), qiymat: (r) => t(GURUH_HOLATI_NOMI[r.holat]), render: (r) => <span className={`lh-belgi ${r.holat}`}>{t(GURUH_HOLATI_NOMI[r.holat])}</span> },
    { kalit: 'masul', nom: t("Mas'ul"), qiymat: (r) => nomlar.seat(r.responsibleSeatId) },
    { kalit: 'izoh', nom: t('Izoh'), qiymat: (r) => r.note, matn: true },
    ...(th.rahbar
      ? ([
          {
            kalit: 'amal',
            nom: '',
            qiymat: () => null,
            render: (r) => (
              <span className="lh-blok-amallar">
                <button type="button" className="btn ikkinchi kichik" aria-label={t('Tahrirlash')} onClick={() => setTahrir(r)}>
                  <Pencil aria-hidden="true" width={14} />
                </button>
                <button
                  type="button"
                  className="btn ikkinchi kichik"
                  aria-label={t('Arxivlash')}
                  onClick={async () => {
                    if (!window.confirm(t('«{n}» guruhini arxivlaysizmi? Lidlardagi bog‘lanish saqlanadi.', { n: r.nomi }))) return;
                    await api.patch(`${base}/talim/guruhlar/${r.id}`, { archived: true });
                    await yukla();
                    await onOzgardi();
                  }}
                >
                  <Archive aria-hidden="true" width={14} />
                </button>
              </span>
            ),
          },
        ] as Ustun<GuruhQator>[])
      : []),
  ];
  return (
    <section className="card ci-blok">
      <div className="ci-blok-bosh">
        <h2>{t('Ochilayotgan guruhlar')}</h2>
        {th.rahbar && (
          <button type="button" className="btn" onClick={() => setTahrir('yangi')}>
            <Plus aria-hidden="true" /> {t('Guruh ochish')}
          </button>
        )}
      </div>
      {!data ? <p className="yordam">{t('Yuklanmoqda…')}</p> : <HisobotJadvali fayl={t('Guruhlar')} ustunlar={ustunlar} qatorlar={data.qatorlar} bosh={t('Hali guruh ochilmagan.')} />}
      {tahrir && (
        <GuruhOyna
          th={th}
          nomlar={nomlar}
          guruh={tahrir === 'yangi' ? null : tahrir}
          onYop={() => setTahrir(null)}
          onSaqlandi={async () => {
            setTahrir(null);
            await yukla();
            await onOzgardi();
          }}
        />
      )}
    </section>
  );
}

function GuruhOyna({ th, nomlar, guruh, onYop, onSaqlandi }: { th: TalimHolat; nomlar: Nomlar; guruh: GuruhQator | null; onYop: () => void; onSaqlandi: () => Promise<void> }) {
  const { base } = useCrm();
  const t = useT();
  const [f, setF] = useState({
    name: guruh?.nomi ?? '',
    course: guruh?.course ?? '',
    teacherSeatId: guruh?.teacherSeatId ?? '',
    days: guruh?.days ?? '',
    time: guruh?.time ?? '',
    startDate: guruh?.startDate ?? '',
    capacity: String(guruh?.capacity ?? 12),
    status: (guruh?.status ?? 'rejada') as string,
    responsibleSeatId: guruh?.responsibleSeatId ?? '',
    note: guruh?.note ?? '',
  });
  const [xato, setXato] = useState<string | null>(null);
  const ustozlar = th.xodimlar.filter((x) => x.roles.includes('ustoz'));
  const variant = (k: 'kurs' | 'kunlar' | 'vaqt') => nomlar.maydon(k)?.options ?? [];
  const yubor = async (e: FormEvent) => {
    e.preventDefault();
    setXato(null);
    const tana = {
      name: f.name,
      course: f.course || null,
      teacherSeatId: f.teacherSeatId || null,
      days: f.days || null,
      time: f.time || null,
      startDate: f.startDate || null,
      capacity: Number(f.capacity),
      status: f.status,
      responsibleSeatId: f.responsibleSeatId || null,
      note: f.note || null,
    };
    try {
      if (guruh) await api.patch(`${base}/talim/guruhlar/${guruh.id}`, tana);
      else await api.post(`${base}/talim/guruhlar`, tana);
      await onSaqlandi();
    } catch (er) {
      setXato(er instanceof ApiError ? t(er.message) : String(er));
    }
  };
  const tanla = (kalit: keyof typeof f, nom: string, variantlar: { id: string; label: string }[]) => (
    <label className="maydon-blok">
      <span>{t(nom)}</span>
      <select className="input" value={f[kalit]} onChange={(e) => setF({ ...f, [kalit]: e.target.value })}>
        <option value="">{t('— tanlanmagan —')}</option>
        {variantlar.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <Oyna
      sarlavha={guruh ? t('Guruhni tahrirlash') : t('Yangi guruh')}
      onYop={onYop}
      onSubmit={yubor}
      past={
        <>
          <button type="button" className="btn ikkinchi" onClick={onYop}>
            {t('Bekor qilish')}
          </button>
          <button type="submit" className="btn">
            {t('Saqlash')}
          </button>
        </>
      }
    >
      <label className="maydon-blok">
        <span>{t('Guruh nomi')}</span>
        <input className="input" required maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
      </label>
      {tanla('course', 'Kurs', variant('kurs'))}
      {tanla('teacherSeatId', 'Ustoz', (ustozlar.length ? ustozlar : th.xodimlar).map((x) => ({ id: x.id, label: x.name })))}
      {tanla('days', "O'qish kunlari", variant('kunlar'))}
      {tanla('time', "O'qish vaqti", variant('vaqt'))}
      <label className="maydon-blok">
        <span>{t('Boshlanish sanasi')}</span>
        <input className="input" type="date" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} />
      </label>
      <label className="maydon-blok">
        <span>{t("Sig'im (o'quvchilar soni)")}</span>
        <input className="input" type="number" min={1} max={500} required value={f.capacity} onChange={(e) => setF({ ...f, capacity: e.target.value })} />
      </label>
      {tanla(
        'status',
        'Holat',
        (['rejada', 'qabul_ochiq', 'boshlandi', 'bekor'] as const).map((s) => ({ id: s, label: t(GURUH_HOLATI_NOMI[s]) })),
      )}
      <p className="lh-izoh">{t('«Kam qoldi» va «To‘ldi» — bo‘sh o‘ringa qarab avtomatik chiqadi.')}</p>
      {tanla('responsibleSeatId', "Mas'ul operator", th.xodimlar.filter((x) => x.isActive).map((x) => ({ id: x.id, label: x.name })))}
      <label className="maydon-blok">
        <span>{t('Izoh')}</span>
        <textarea className="input" rows={2} maxLength={2000} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
      </label>
      {xato && <div className="xato-qator">{xato}</div>}
    </Oyna>
  );
}

interface ProbniyQator {
  id: string;
  dealId: string;
  dealName: string;
  kind: 'probniy' | 'birinchi_dars';
  scheduledAt: string;
  teacherSeatId: string | null;
  sotuvchiSeatId: string | null;
  attended: boolean | null;
  result: string | null;
  note: string | null;
}

function ProbniylarJadvali({ th, nomlar }: { th: TalimHolat; nomlar: Nomlar }) {
  const { base } = useCrm();
  const t = useT();
  const bugun = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  const sana = (d: Date) => `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  const [davr, setDavr] = useState({ dan: sana(bugun), gacha: sana(new Date(bugun.getTime() + 6 * 86_400_000)) });
  const [ustoz, setUstoz] = useState('');
  const [qatorlar, setQatorlar] = useState<ProbniyQator[] | null>(null);
  const [xato, setXato] = useState<string | null>(null);
  const yukla = useCallback(async () => {
    const r = await api.get<{ items: ProbniyQator[] }>(`${base}/talim/probniylar?dan=${davr.dan}&gacha=${davr.gacha}${ustoz ? `&ustoz=${ustoz}` : ''}`);
    setQatorlar(r.items);
  }, [base, davr, ustoz]);
  useEffect(() => {
    void yukla();
  }, [yukla]);
  const belgila = async (id: string, tana: Record<string, unknown>) => {
    setXato(null);
    try {
      await api.patch(`${base}/talim/probniy/${id}`, tana);
      await yukla();
    } catch (e) {
      setXato(e instanceof ApiError ? t(e.message) : String(e));
    }
  };
  const kunlar = useMemo(() => {
    const m = new Map<string, ProbniyQator[]>();
    for (const q of qatorlar ?? []) {
      const k = sana(new Date(q.scheduledAt));
      m.set(k, [...(m.get(k) ?? []), q]);
    }
    return [...m.entries()];
  }, [qatorlar]);
  return (
    <section className="card ci-blok">
      <div className="lh-qator-forma">
        <label>
          {t('Dan')}
          <input className="input" type="date" value={davr.dan} onChange={(e) => setDavr({ ...davr, dan: e.target.value })} />
        </label>
        <label>
          {t('Gacha')}
          <input className="input" type="date" value={davr.gacha} onChange={(e) => setDavr({ ...davr, gacha: e.target.value })} />
        </label>
        {th.rahbar && (
          <label>
            {t('Ustoz')}
            <select className="input" value={ustoz} onChange={(e) => setUstoz(e.target.value)}>
              <option value="">{t('Hammasi')}</option>
              {th.xodimlar
                .filter((x) => x.roles.includes('ustoz'))
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
            </select>
          </label>
        )}
      </div>
      {xato && <div className="xato-qator">{xato}</div>}
      {!qatorlar ? (
        <p className="yordam">{t('Yuklanmoqda…')}</p>
      ) : kunlar.length === 0 ? (
        <p className="lh-izoh">{t('Bu kunlarda probniy yoki 1-dars yo‘q.')}</p>
      ) : (
        kunlar.map(([kun, xs]) => (
          <div key={kun}>
            <div className="lh-kun-sarlavha">{kun}</div>
            <div className="lh-jadval-qobiq">
              <table className="lh-jadval">
                <thead>
                  <tr>
                    <th>{t('Vaqt')}</th>
                    <th>{t('Turi')}</th>
                    <th>{t('Lid')}</th>
                    <th>{t('Ustoz')}</th>
                    <th>{t('Sotuvchi')}</th>
                    <th>{t('Keldimi')}</th>
                    <th>{t('Natija')}</th>
                  </tr>
                </thead>
                <tbody>
                  {xs.map((q) => {
                    const d = new Date(q.scheduledAt);
                    const natijalar = q.kind === 'probniy' ? ['dars_sotildi', 'oylab_koradi', 'rad'] : ['kurs_sotildi', 'oylab_koradi', 'rad'];
                    return (
                      <tr key={q.id}>
                        <td>{`${p(d.getHours())}:${p(d.getMinutes())}`}</td>
                        <td>{q.kind === 'probniy' ? t('Probniy') : t('1-dars')}</td>
                        <td className="matn">
                          <Link to={`/crm/bitimlar/${q.dealId}`}>{q.dealName}</Link>
                        </td>
                        <td>{nomlar.seat(q.teacherSeatId)}</td>
                        <td>{q.sotuvchiSeatId ? nomlar.seat(q.sotuvchiSeatId) : '—'}</td>
                        <td>
                          <span className="lh-sinov-amal">
                            <button type="button" className="btn ikkinchi kichik" aria-pressed={q.attended === true} onClick={() => void belgila(q.id, { attended: true })}>
                              <Check aria-hidden="true" width={13} /> {t('Keldi')}
                            </button>
                            <button type="button" className="btn ikkinchi kichik" aria-pressed={q.attended === false} onClick={() => void belgila(q.id, { attended: false })}>
                              <X aria-hidden="true" width={13} /> {t('Kelmadi')}
                            </button>
                          </span>
                        </td>
                        <td>
                          {q.attended ? (
                            <select className="input" value={q.result ?? ''} onChange={(e) => void belgila(q.id, { result: e.target.value || null })}>
                              <option value="">{t('— tanlang —')}</option>
                              {natijalar.map((n) => (
                                <option key={n} value={n}>
                                  {t(PROBNIY_NATIJA_NOMI[n] ?? n)}
                                </option>
                              ))}
                            </select>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ))
      )}
    </section>
  );
}
