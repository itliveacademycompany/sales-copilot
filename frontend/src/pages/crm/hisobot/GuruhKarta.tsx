import { ArrowLeft, CalendarRange, Lock, Pencil, Unlock } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, ApiError } from '../../../api';
import { useCrm } from '../../../crm/malumot';
import { GURUH_HOLATI_NOMI, KUN_GURUHLARI, kunGuruhi, nomlarYasa, sanaDMY, slotIndeksi, slotNomi, sonFmt, useTalimHolat, type GuruhQator } from '../../../crm/talim';
import { useT } from '../../../i18n';
import { GuruhOyna } from './GuruhOyna';
import './lid-hisobot.css';

interface Karta {
  guruh: {
    id: string;
    name: string;
    course: string | null;
    teacherSeatId: string | null;
    days: string | null;
    time: string | null;
    startDate: string | null;
    capacity: number;
    status: string;
    responsibleSeatId: string | null;
    note: string | null;
    branchId: string | null;
    room: number | null;
    audience: string | null;
    dars: string | null;
    probniy: string | null;
    closedAt: string | null;
  };
  lidlar: { id: string; name: string; stageName: string; stageKind: string; amount: number | null; contactName: string | null; contactPhone: string | null; createdAt: string }[];
  fakt: number;
}

/** Guruh kartasi — dars jadvalidagi blok bosilganda ochiladi. */
export function GuruhKarta() {
  const { id } = useParams<{ id: string }>();
  const { holat: crm, base, seatlar } = useCrm();
  const t = useT();
  const { holat: th, yukla: thYukla } = useTalimHolat();
  const [k, setK] = useState<Karta | null>(null);
  const [xato, setXato] = useState<string | null>(null);
  const [tahrir, setTahrir] = useState(false);
  const nomlar = useMemo(() => nomlarYasa(crm, seatlar, th, t), [crm, seatlar, th, t]);
  const yukla = useCallback(async () => {
    try {
      setK(await api.get<Karta>(`${base}/talim/guruhlar/${id}`));
    } catch (e) {
      setXato(e instanceof ApiError ? t(e.message) : String(e));
    }
  }, [base, id, t]);
  useEffect(() => {
    void yukla();
  }, [yukla]);

  if (xato) return <div className="ci-sahifa"><div className="card xato-qator">{xato}</div></div>;
  if (!k || !th) return <div className="ci-sahifa"><div className="card yuklanmoqda">{t('Yuklanmoqda…')}</div></div>;
  const g = k.guruh;
  const filial = th.filiallar.find((x) => x.id === g.branchId);
  const kun = kunGuruhi(nomlar.maydon('kunlar')?.options.find((o) => o.id === g.days)?.label);
  const slot = slotIndeksi(nomlar.maydon('vaqt')?.options.find((o) => o.id === g.time)?.label);
  const bugun = new Date().toISOString().slice(0, 10);
  const yopiq = g.status === 'yopildi' || g.status === 'bekor';
  const jadvalHolati = yopiq ? t(GURUH_HOLATI_NOMI[g.status as 'yopildi' | 'bekor']) : g.startDate && g.startDate > bugun ? t('Rejada') : t('Faol');
  const qator: GuruhQator = {
    id: g.id,
    nomi: g.name,
    course: g.course,
    teacherSeatId: g.teacherSeatId,
    days: g.days,
    time: g.time,
    startDate: g.startDate,
    capacity: g.capacity,
    yozilgan: k.fakt,
    qiziqqan: 0,
    boshOrin: g.capacity - k.fakt,
    status: g.status,
    holat: 'rejada',
    responsibleSeatId: g.responsibleSeatId,
    note: g.note,
    branchId: g.branchId,
    room: g.room,
    audience: g.audience,
    dars: g.dars,
    probniy: g.probniy,
    yettiKunda: false,
  };
  const holatniAlmashtir = async (status: string) => {
    if (status === 'yopildi' && !window.confirm(t('Guruhni yopasizmi? Dars jadvalidagi bloki bo‘shaydi, o‘quvchilar ro‘yxati saqlanadi.'))) return;
    try {
      await api.patch(`${base}/talim/guruhlar/${g.id}`, { status });
      await Promise.all([yukla(), thYukla()]);
    } catch (e) {
      setXato(e instanceof ApiError ? t(e.message) : String(e));
    }
  };
  const maydon = (nom: string, qiymat: React.ReactNode) => (
    <div className="lh-karta-maydon">
      <span>{t(nom)}</span>
      <b>{qiymat || '—'}</b>
    </div>
  );
  const jadvalHavolasi = `/crm/dars-jadvali?${new URLSearchParams({ ...(g.branchId ? { filial: g.branchId } : {}), ...(g.startDate && g.startDate > bugun ? { oy: g.startDate.slice(0, 7) } : {}) }).toString()}`;

  return (
    <div className="ci-sahifa">
      <div className="ci-bosh">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <Link to="/crm/dars-jadvali" className="btn ikkinchi kichik" aria-label={t('Orqaga')}>
            <ArrowLeft aria-hidden="true" width={15} />
          </Link>
          <h1 style={{ margin: 0 }}>{g.name}</h1>
          <span className={`lh-belgi ${yopiq ? g.status : g.startDate && g.startDate > bugun ? 'rejada' : 'boshlandi'}`}>{jadvalHolati}</span>
        </div>
        <div className="lh-blok-amallar">
          <Link className="btn ikkinchi kichik" to={jadvalHavolasi}>
            <CalendarRange aria-hidden="true" width={14} /> {t('Dars jadvalida')}
          </Link>
          {th.rahbar && (
            <>
              <button type="button" className="btn ikkinchi kichik" onClick={() => setTahrir(true)}>
                <Pencil aria-hidden="true" width={14} /> {t('Tahrirlash')}
              </button>
              {yopiq ? (
                <button type="button" className="btn ikkinchi kichik" onClick={() => void holatniAlmashtir('qabul_ochiq')}>
                  <Unlock aria-hidden="true" width={14} /> {t('Qayta ochish')}
                </button>
              ) : (
                <button type="button" className="btn ikkinchi kichik" onClick={() => void holatniAlmashtir('yopildi')}>
                  <Lock aria-hidden="true" width={14} /> {t('Guruhni yopish')}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      <section className="card ci-blok">
        <div className="lh-karta-tor">
          {maydon('Filial', filial?.name)}
          {maydon('Xona', g.room ? t('{n}-xona', { n: g.room }) : null)}
          {maydon('Kunlar', kun ? t(KUN_GURUHLARI.find((x) => x.kod === kun)!.nomi) : nomlar.maydon('kunlar')?.options.find((o) => o.id === g.days)?.label)}
          {maydon('Vaqt', slot !== null ? slotNomi(slot) : nomlar.maydon('vaqt')?.options.find((o) => o.id === g.time)?.label)}
          {maydon('Kurs (fan)', g.course ? nomlar.variant('kurs', g.course) : null)}
          {maydon('Ustoz', g.teacherSeatId ? nomlar.seat(g.teacherSeatId) : null)}
          {maydon('Kimga', g.audience)}
          {maydon('Ochilish sanasi', sanaDMY(g.startDate))}
          {maydon("O'quvchi  R · F", `${g.capacity} · ${k.fakt}`)}
          {maydon('Bajarilish', g.capacity ? `${sonFmt(Math.round((k.fakt / g.capacity) * 1000) / 10, 1)}%` : '—')}
          {maydon('Dars  ·  Probniy', [g.dars, g.probniy].filter(Boolean).join('  ·  '))}
          {maydon('Holat (CRM)', t(GURUH_HOLATI_NOMI[(g.status as keyof typeof GURUH_HOLATI_NOMI) ?? 'rejada'] ?? g.status))}
          {maydon("Mas'ul", g.responsibleSeatId ? nomlar.seat(g.responsibleSeatId) : null)}
          {maydon('Izoh', g.note)}
        </div>
      </section>

      <section className="card ci-blok">
        <div className="ci-blok-bosh">
          <h2>{t('Guruhdagi o‘quvchilar ({n})', { n: k.lidlar.length })}</h2>
          <span className="yordam">{t('Fakt (F) — to‘lov qilganlar: {n}', { n: k.fakt })}</span>
        </div>
        {k.lidlar.length === 0 ? (
          <p className="lh-izoh">{t('Hali o‘quvchi yo‘q. Lid kartasidagi «O‘quv jarayoni» blokida guruhni tanlang.')}</p>
        ) : (
          <div className="lh-jadval-qobiq">
            <table className="lh-jadval">
              <thead>
                <tr>
                  <th>{t('Lid')}</th>
                  <th>{t('Telefon')}</th>
                  <th>{t('Holat')}</th>
                  <th className="ong">{t('Summa')}</th>
                </tr>
              </thead>
              <tbody>
                {k.lidlar.map((l) => (
                  <tr key={l.id} className={l.stageKind === 'won' ? 'lh-qator-yaxshi' : undefined}>
                    <td className="matn">
                      <Link className="lh-havola" to={`/crm/bitimlar/${l.id}`}>
                        {l.name}
                      </Link>
                    </td>
                    <td>{l.contactPhone ?? '—'}</td>
                    <td>{l.stageName}</td>
                    <td className="ong">{l.amount === null ? '—' : sonFmt(l.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {tahrir && (
        <GuruhOyna
          th={th}
          nomlar={nomlar}
          guruh={qator}
          onYop={() => setTahrir(false)}
          onSaqlandi={async () => {
            setTahrir(false);
            await Promise.all([yukla(), thYukla()]);
          }}
        />
      )}
    </div>
  );
}
