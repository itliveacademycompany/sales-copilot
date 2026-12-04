import { Plus } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { api, ApiError } from '../../../api';
import { Oyna } from '../../../crm/Oyna';
import { useCrm } from '../../../crm/malumot';
import { GURUH_HOLATI_NOMI, KUN_GURUHLARI, kunGuruhi, slotIndeksi, slotNomi, type DarsJadvali, type GuruhQator, type Nomlar, type TalimHolat } from '../../../crm/talim';
import { useT } from '../../../i18n';

export interface GuruhBoshlangich {
  branchId?: string;
  room?: number;
  days?: string;
  time?: string;
}

/**
 * Guruh ochish / tahrirlash (faqat rahbar). Filial × kunlar × vaqt × xona —
 * dars jadvalidagi bloki: band bo'lsa saqlashdan OLDIN ogohlantiriladi
 * (server ham tekshiradi). Jadvalning bo'sh blokidan ochilsa — joyi oldindan tanlangan.
 */
export function GuruhOyna({
  th,
  nomlar,
  guruh,
  boshlangich,
  onYop,
  onSaqlandi,
}: {
  th: TalimHolat;
  nomlar: Nomlar;
  guruh: GuruhQator | null;
  boshlangich?: GuruhBoshlangich;
  onYop: () => void;
  onSaqlandi: () => Promise<void>;
}) {
  const { base, yangila } = useCrm();
  const t = useT();
  const [f, setF] = useState({
    name: guruh?.nomi ?? '',
    branchId: guruh?.branchId ?? boshlangich?.branchId ?? th.filiallar[0]?.id ?? '',
    room: String(guruh?.room ?? boshlangich?.room ?? ''),
    course: guruh?.course ?? '',
    teacherSeatId: guruh?.teacherSeatId ?? '',
    audience: guruh?.audience ?? '',
    days: guruh?.days ?? boshlangich?.days ?? '',
    time: guruh?.time ?? boshlangich?.time ?? '',
    startDate: guruh?.startDate ?? '',
    capacity: String(guruh?.capacity ?? 12),
    dars: guruh?.dars ?? '',
    probniy: guruh?.probniy ?? '',
    status: (guruh?.status ?? 'rejada') as string,
    responsibleSeatId: guruh?.responsibleSeatId ?? '',
    note: guruh?.note ?? '',
  });
  const [xato, setXato] = useState<string | null>(null);
  const [band, setBand] = useState(false);
  const [jadval, setJadval] = useState<DarsJadvali | null>(null);
  const [yangiKurs, setYangiKurs] = useState<string | null>(null);
  const ustozlar = th.xodimlar.filter((x) => x.isActive && x.roles.includes('ustoz'));
  const variant = (k: 'kurs' | 'kunlar' | 'vaqt') => nomlar.maydon(k)?.options ?? [];
  const filial = th.filiallar.find((x) => x.id === f.branchId);

  // Band blokni oldindan ko'rish uchun — tanlangan filialning joriy jadvali
  useEffect(() => {
    if (!f.branchId) return setJadval(null);
    let bekor = false;
    api
      .get<DarsJadvali>(`${base}/talim/jadval?filial=${f.branchId}`)
      .then((r) => !bekor && setJadval(r))
      .catch(() => !bekor && setJadval(null));
    return () => {
      bekor = true;
    };
  }, [base, f.branchId]);

  const kun = kunGuruhi(variant('kunlar').find((o) => o.id === f.days)?.label);
  const slot = slotIndeksi(variant('vaqt').find((o) => o.id === f.time)?.label);
  const yopiq = f.status === 'yopildi' || f.status === 'bekor';
  const bandXabar = useMemo(() => {
    if (!jadval || yopiq || kun === null || slot === null || !f.room) return null;
    const b = jadval.bloklar.find((x) => x.kun === kun && x.slot === slot && x.xona === Number(f.room) && x.groupId !== guruh?.id);
    if (!b) return null;
    return `${f.room}-xona, ${KUN_GURUHLARI.find((x) => x.kod === kun)!.nomi} ${slotNomi(slot)} band — ${b.kurs ?? b.nomi}${b.ustoz ? `, ${b.ustoz}` : ''}`;
  }, [jadval, yopiq, kun, slot, f.room, guruh?.id]);
  const jadvalgaTushmaydi = Boolean(f.branchId && f.room) && (kun === null || slot === null);

  // Vaqt: jadvaldagi 6 ta slot boshlanishiga mos variantlar (eski boshqa qiymat bo'lsa — u ham ko'rinadi)
  const vaqtlar = variant('vaqt').filter((o) => slotIndeksi(o.label) !== null || o.id === f.time);

  const yubor = async (e: FormEvent) => {
    e.preventDefault();
    if (bandXabar) return;
    setXato(null);
    setBand(true);
    const tana = {
      name: f.name,
      branchId: f.branchId || null,
      room: f.room ? Number(f.room) : null,
      course: f.course || null,
      teacherSeatId: f.teacherSeatId || null,
      audience: f.audience || null,
      days: f.days || null,
      time: f.time || null,
      startDate: f.startDate || null,
      capacity: Number(f.capacity),
      dars: f.dars || null,
      probniy: f.probniy || null,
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
    } finally {
      setBand(false);
    }
  };

  const kursQosh = async () => {
    const nom = (yangiKurs ?? '').trim();
    const m = nomlar.maydon('kurs');
    if (!nom || !m) return;
    setXato(null);
    try {
      await api.patch(`${base}/crm-fields/${m.id}`, { options: [...m.options.map((o) => ({ id: o.id, label: o.label })), { label: nom }] });
      await yangila();
      setYangiKurs(null);
      // Yangi variant ID si CRM holati yangilangach ma'lum bo'ladi
      const r = await api.get<{ fields: { id: string; options: { id: string; label: string }[] }[] }>(`${base}/crm-app`);
      const v = r.fields.find((x) => x.id === m.id)?.options.find((o) => o.label === nom);
      if (v) setF((x) => ({ ...x, course: v.id }));
    } catch (er) {
      setXato(er instanceof ApiError ? t(er.message) : String(er));
    }
  };

  const tanla = (kalit: keyof typeof f, nom: string, variantlar: { id: string; label: string }[], bosh = '— tanlanmagan —') => (
    <label className="maydon-blok">
      <span>{t(nom)}</span>
      <select className="input" value={f[kalit]} onChange={(e) => setF({ ...f, [kalit]: e.target.value })}>
        <option value="">{t(bosh)}</option>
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
      keng
      past={
        <>
          <button type="button" className="btn ikkinchi" onClick={onYop}>
            {t('Bekor qilish')}
          </button>
          <button type="submit" className="btn" disabled={band || Boolean(bandXabar)}>
            {band ? t('Saqlanmoqda…') : t('Saqlash')}
          </button>
        </>
      }
    >
      <div className="lh-guruh-forma">
        <label className="maydon-blok keng">
          <span>{t('Guruh nomi')}</span>
          <input className="input" required maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </label>
        {tanla('branchId', 'Filial', th.filiallar.map((x) => ({ id: x.id, label: x.name })))}
        {tanla(
          'room',
          'Xona',
          Array.from({ length: filial?.rooms ?? 0 }, (_, i) => ({ id: String(i + 1), label: `${i + 1}-xona` })),
        )}
        {tanla('days', "O'qish kunlari", variant('kunlar'))}
        {tanla(
          'time',
          'Vaqt',
          vaqtlar.map((o) => {
            const i = slotIndeksi(o.label);
            return { id: o.id, label: i === null ? o.label : slotNomi(i) };
          }),
        )}
        <div className="maydon-blok">
          <span>{t('Kurs (fan)')}</span>
          <div style={{ display: 'flex', gap: 6 }}>
            <select className="input" style={{ flex: 1 }} value={f.course} onChange={(e) => setF({ ...f, course: e.target.value })} aria-label={t('Kurs (fan)')}>
              <option value="">{t('— tanlanmagan —')}</option>
              {variant('kurs').map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
            {th.rahbar && (
              <button type="button" className="btn ikkinchi kichik" aria-label={t('Yangi kurs qo‘shish')} title={t('Yangi kurs qo‘shish')} onClick={() => setYangiKurs('')}>
                <Plus aria-hidden="true" width={14} />
              </button>
            )}
          </div>
          {yangiKurs !== null && (
            <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
              <input className="input" style={{ flex: 1 }} autoFocus placeholder={t('Masalan: Biologiya')} value={yangiKurs} maxLength={100} onChange={(e) => setYangiKurs(e.target.value)} />
              <button type="button" className="btn kichik" disabled={!yangiKurs.trim()} onClick={() => void kursQosh()}>
                {t('Qo‘shish')}
              </button>
            </div>
          )}
        </div>
        {tanla('teacherSeatId', 'Ustoz', (ustozlar.length ? ustozlar : th.xodimlar.filter((x) => x.isActive)).map((x) => ({ id: x.id, label: x.name })))}
        <label className="maydon-blok">
          <span>{t('Kimga')}</span>
          <input className="input" maxLength={120} placeholder={t('Masalan: 1-kurs talabalari')} value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value })} />
        </label>
        <label className="maydon-blok">
          <span>{t('Ochilish sanasi')}</span>
          <input className="input" type="date" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} />
        </label>
        <label className="maydon-blok">
          <span>{t("Reja o'quvchi soni (R)")}</span>
          <input className="input" type="number" min={1} max={500} required value={f.capacity} onChange={(e) => setF({ ...f, capacity: e.target.value })} />
        </label>
        <label className="maydon-blok">
          <span>{t('Dars')}</span>
          <input className="input" maxLength={40} value={f.dars} onChange={(e) => setF({ ...f, dars: e.target.value })} />
        </label>
        <label className="maydon-blok">
          <span>{t('Probniy')}</span>
          <input className="input" maxLength={40} value={f.probniy} onChange={(e) => setF({ ...f, probniy: e.target.value })} />
        </label>
        {tanla(
          'status',
          'Holat',
          (['rejada', 'qabul_ochiq', 'boshlandi', 'yopildi', 'bekor'] as const).map((s) => ({ id: s, label: t(GURUH_HOLATI_NOMI[s]) })),
        )}
        {tanla('responsibleSeatId', "Mas'ul", th.xodimlar.filter((x) => x.isActive).map((x) => ({ id: x.id, label: x.name })))}
        <label className="maydon-blok keng">
          <span>{t('Izoh')}</span>
          <textarea className="input" rows={2} maxLength={2000} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </label>
      </div>
      <p className="lh-izoh">
        {t('Jadvalda holat sanadan: ochilish sanasi bugundan keyin — «Rejada», yetib kelganda — «Faol». Fakt (F) — guruhga yozilib to‘lov qilgan o‘quvchilar, CRM o‘zi sanaydi. «Yopildi» yoki «Bekor» — blok bo‘shaydi.')}
      </p>
      {bandXabar && (
        <div className="xato-qator" role="alert">
          ⚠ {bandXabar}
        </div>
      )}
      {jadvalgaTushmaydi && !bandXabar && <div className="yordam">{t('Kunlar va vaqtni jadval slotlaridan tanlang — aks holda guruh jadvalga tushmaydi.')}</div>}
      {!th.filiallar.length && <div className="yordam">{t('Filial hali yo‘q — «Dars jadvali» bo‘limida qo‘shing.')}</div>}
      {xato && <div className="xato-qator">{xato}</div>}
    </Oyna>
  );
}
