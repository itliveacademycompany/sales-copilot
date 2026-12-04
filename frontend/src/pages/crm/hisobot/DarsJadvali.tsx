import { Building2, Pencil, Plus, Printer } from 'lucide-react';
import { Fragment, useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../../../api';
import { Oyna } from '../../../crm/Oyna';
import { useCrm } from '../../../crm/malumot';
import {
  KUN_GURUHLARI,
  kunGuruhi,
  nomlarYasa,
  sanaDMY,
  slotIndeksi,
  useTalimHolat,
  type DarsJadvali as Jadval,
  type Filial,
  type JadvalBlok,
  type KunGuruhi,
} from '../../../crm/talim';
import { useT } from '../../../i18n';
import { GuruhOyna, type GuruhBoshlangich } from './GuruhOyna';
import './dars-jadvali.css';
import './lid-hisobot.css';

const OYLAR = ['Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun', 'Iyul', 'Avgust', 'Sentabr', 'Oktabr', 'Noyabr', 'Dekabr'];

/** Excel ustun kengliklari (px): A ajratuvchi, B kun, C vaqt, D yorliq, xonalar (E 85, qolgani 96), S ajratuvchi. */
const KENG = { a: 15, b: 47, c: 96, d: 124, xonaBirinchi: 85, xona: 96, s: 26 };
/** Qotirilgan qatorlar (Excel E5): 1-qator 45, 2–3-qatorlar 26, 4-qator 34 px. */
const TEPA = [0, 45, 71, 97];
const CHAP = { a: 0, b: KENG.a, c: KENG.a + KENG.b, d: KENG.a + KENG.b + KENG.c };
/** O'ng panel ustunlari (T…AA). */
const PANEL_KENG = [103, 75, 117, 96, 68, 145, 120, 131];

const foizMatn = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${v.toLocaleString('ru-RU', { maximumFractionDigits: 1 })}%`);

/**
 * DARS JADVALI — Google Sheets shablonining aniq nusxasi (tuzilish, matn, rang).
 * Jadvalni hech kim qo'lda to'ldirmaydi: guruh kartasidagi filial, kunlar, vaqt
 * va xona — uning bloki. Har 30 soniyada va oynaga qaytilganda yangilanadi.
 * Blok bosilsa — guruh kartasi; bo'sh blok (rahbar) — shu joyga yangi guruh.
 */
export function DarsJadvaliSahifasi() {
  const { holat: crm, base, seatlar } = useCrm();
  const t = useT();
  const navigate = useNavigate();
  const { holat: th, yukla: thYukla } = useTalimHolat();
  const [params, setParams] = useSearchParams();
  const [j, setJ] = useState<Jadval | null>(null);
  const [xato, setXato] = useState<string | null>(null);
  const [yangi, setYangi] = useState<GuruhBoshlangich | null>(null);
  const [filialOyna, setFilialOyna] = useState<Filial | 'yangi' | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const nomlar = useMemo(() => nomlarYasa(crm, seatlar, th, t), [crm, seatlar, th, t]);

  const filialId = params.get('filial') ?? undefined;
  const oy = params.get('oy') ?? undefined;
  const yukla = useCallback(async () => {
    try {
      const q = new URLSearchParams();
      if (filialId) q.set('filial', filialId);
      if (oy) q.set('oy', oy);
      setJ(await api.get<Jadval>(`${base}/talim/jadval?${q.toString()}`));
      setXato(null);
    } catch (e) {
      setXato(e instanceof ApiError ? t(e.message) : String(e));
    }
  }, [base, filialId, oy, t]);
  useEffect(() => {
    void yukla();
    // Real vaqt: guruh boshqa joyda ochilsa/o'zgarsa ham jadval o'zi yangilanadi
    const taymer = window.setInterval(() => void yukla(), 30_000);
    const fokus = () => void yukla();
    window.addEventListener('focus', fokus);
    return () => {
      window.clearInterval(taymer);
      window.removeEventListener('focus', fokus);
    };
  }, [yukla]);

  const ornat = (o: Record<string, string | undefined>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(o)) (v ? p.set(k, v) : p.delete(k));
    setParams(p, { replace: true });
  };

  if (!th || (!j && !xato)) return <div className="ci-sahifa"><div className="card yuklanmoqda">{t('Yuklanmoqda…')}</div></div>;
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
  const rahbar = th.rahbar;

  // Variant ID lari (bo'sh blokdan yangi guruh ochilganda joyi oldindan tanlanadi)
  const kunVariant = (k: KunGuruhi) => nomlar.maydon('kunlar')?.options.find((o) => kunGuruhi(o.label) === k)?.id;
  const vaqtVariant = (slot: number) => nomlar.maydon('vaqt')?.options.find((o) => slotIndeksi(o.label) === slot)?.id;

  return (
    <div className="ci-sahifa dj-sahifa">
      <div className="dj-boshqaruv">
        <div className="tab-qator" role="tablist" aria-label={t('Filiallar')}>
          {(j?.filiallar ?? []).map((f) => (
            <button key={f.id} type="button" role="tab" aria-selected={j?.filial?.id === f.id} className={`tab${j?.filial?.id === f.id ? ' active' : ''}`} onClick={() => ornat({ filial: f.id })}>
              <Building2 aria-hidden="true" /> {f.name}
            </button>
          ))}
        </div>
        <div className="lh-blok-amallar">
          {rahbar && j?.filial && (
            <button type="button" className="btn ikkinchi kichik" onClick={() => setFilialOyna(j.filial!)}>
              <Pencil aria-hidden="true" /> {t('Filial')}
            </button>
          )}
          {rahbar && (
            <button type="button" className="btn ikkinchi kichik" onClick={() => setFilialOyna('yangi')}>
              <Plus aria-hidden="true" /> {t('Filial qo‘shish')}
            </button>
          )}
          <button type="button" className="btn ikkinchi kichik" onClick={() => window.print()}>
            <Printer aria-hidden="true" /> {t('Chop etish')}
          </button>
        </div>
      </div>

      {xato && <div className="card xato-qator">{xato}</div>}
      {j && !j.filial && (
        <div className="card lh-bosh">
          <p>{t('Filial hali yo‘q. Masalan: «Sayxun filiali» va «Stomatologiya filiali» — har biri o‘z dars jadvali bilan.')}</p>
          {rahbar ? (
            <button type="button" className="btn" onClick={() => setFilialOyna('yangi')}>
              <Plus aria-hidden="true" /> {t('Filial qo‘shish')}
            </button>
          ) : (
            <p className="yordam">{t('Filialni rahbar qo‘shadi.')}</p>
          )}
        </div>
      )}

      {j?.filial && j.jami && (
        <Varaq
          j={j}
          onOy={(v) => ornat({ oy: v })}
          hover={hover}
          setHover={setHover}
          onBlok={(b) => navigate(`/crm/guruhlar/${b.groupId}`)}
          onBosh={
            rahbar
              ? (kun, slot, xona) => setYangi({ branchId: j.filial!.id, room: xona, days: kunVariant(kun), time: vaqtVariant(slot) })
              : undefined
          }
          onPanel={(id) => navigate(`/crm/guruhlar/${id}`)}
        />
      )}

      {j && j.joylashmagan.length > 0 && (
        <div className="card dj-ogoh">
          <b>{t('Jadvalga tushmagan guruhlar ({n})', { n: j.joylashmagan.length })}</b>
          <ul>
            {j.joylashmagan.map((x) => (
              <li key={x.groupId}>
                <Link to={`/crm/guruhlar/${x.groupId}`}>{x.nomi}</Link> — {t(x.sabab)}
              </li>
            ))}
          </ul>
        </div>
      )}

      {yangi && th && (
        <GuruhOyna
          th={th}
          nomlar={nomlar}
          guruh={null}
          boshlangich={yangi}
          onYop={() => setYangi(null)}
          onSaqlandi={async () => {
            setYangi(null);
            await Promise.all([yukla(), thYukla()]);
          }}
        />
      )}
      {filialOyna && (
        <FilialOyna
          filial={filialOyna === 'yangi' ? null : filialOyna}
          onYop={() => setFilialOyna(null)}
          onSaqlandi={async (id) => {
            setFilialOyna(null);
            await Promise.all([yukla(), thYukla()]);
            if (id) ornat({ filial: id });
          }}
        />
      )}
    </div>
  );
}

/** Varaq: chapda jadval, o'ngda "Rejadagi guruhlar" paneli. */
function Varaq({
  j,
  onOy,
  hover,
  setHover,
  onBlok,
  onBosh,
  onPanel,
}: {
  j: Jadval;
  onOy: (oy: string) => void;
  hover: string | null;
  setHover: (id: string | null) => void;
  onBlok: (b: JadvalBlok) => void;
  onBosh?: (kun: KunGuruhi, slot: number, xona: number) => void;
  onPanel: (groupId: string) => void;
}) {
  const t = useT();
  const filial = j.filial!;
  const jami = j.jami!;
  const xonalar = Array.from({ length: filial.rooms }, (_, i) => i + 1);
  const ustunSoni = 4 + filial.rooms * 2 + 1;
  const blok = useMemo(() => new Map(j.bloklar.map((b) => [`${b.kun}|${b.slot}|${b.xona}`, b])), [j.bloklar]);
  const joriyYil = j.bugun.slice(0, 4);
  const oylar = useMemo(() => {
    const [y, m] = j.bugun.split('-').map(Number) as [number, number];
    const r: { v: string; nom: string }[] = [];
    for (let i = -12; i <= 12; i++) {
      const d = new Date(Date.UTC(y, m - 1 + i, 1));
      const v = d.toISOString().slice(0, 7);
      r.push({ v, nom: `${OYLAR[d.getUTCMonth()]}${v.slice(0, 4) === joriyYil ? '' : ` ${v.slice(0, 4)}`}` });
    }
    return r;
  }, [j.bugun, joriyYil]);
  const sticky = (tepa?: number, chap?: number) => ({
    ...(tepa !== undefined ? { top: TEPA[tepa] } : {}),
    ...(chap !== undefined ? { left: chap } : {}),
  });
  const st = (tepa?: number, chap?: number) => `${tepa !== undefined ? 'dj-st' : ''} ${chap !== undefined ? 'dj-sl' : ''}`;

  const blokKatagi = (kun: KunGuruhi, slot: number, xona: number, qator: number) => {
    const b = blok.get(`${kun}|${slot}|${xona}`);
    const past = qator === 5 ? ' past' : '';
    if (!b) {
      const cls = `dj-b bosh-blok${past}${onBosh ? ' qoshsa' : ''}`;
      const bos = onBosh ? () => onBosh(kun, slot, xona) : undefined;
      const sarl = onBosh ? t('Bo‘sh — shu joyga guruh ochish') : undefined;
      if (qator >= 1 && qator <= 3) return <td key={xona} colSpan={2} className={`${cls} chap`} onClick={bos} title={sarl} />;
      return (
        <Fragment key={xona}>
          <td className={`${cls} chap`} onClick={bos} title={sarl} />
          <td className={cls} onClick={bos} title={sarl} />
        </Fragment>
      );
    }
    const rang = b.rang === 'bosh' ? '' : ` ${b.rang}`;
    const cls = `dj-b bor${rang}${past}`;
    const ev = {
      onClick: () => onBlok(b),
      onMouseEnter: () => setHover(b.groupId),
      onMouseLeave: () => setHover(null),
      title: `${b.nomi} — ${t('kartani ochish')}`,
      style: hover === b.groupId ? { filter: 'brightness(0.95)' } : undefined,
    };
    if (qator === 0)
      return (
        <Fragment key={xona}>
          <td className={`${cls} chap holat-q`} {...ev}>
            {t(b.holat)}
          </td>
          <td className={`${cls} sana-q`} {...ev}>
            {sanaDMY(b.sana)}
          </td>
        </Fragment>
      );
    if (qator === 1)
      return (
        <td key={xona} colSpan={2} className={`${cls} chap kurs`} {...ev}>
          {b.kurs ?? b.nomi}
        </td>
      );
    if (qator === 2)
      return (
        <td key={xona} colSpan={2} className={`${cls} chap`} {...ev}>
          {b.ustoz ?? ''}
        </td>
      );
    if (qator === 3)
      return (
        <td key={xona} colSpan={2} className={`${cls} chap`} {...ev}>
          {b.kimga ?? ''}
        </td>
      );
    if (qator === 4)
      return (
        <Fragment key={xona}>
          <td className={`${cls} chap`} {...ev}>
            {b.dars ?? ''}
          </td>
          <td className={cls} {...ev}>
            {b.probniy ?? ''}
          </td>
        </Fragment>
      );
    return (
      <Fragment key={xona}>
        <td className={`${cls} chap rf`} {...ev}>
          {b.r}
        </td>
        <td className={`${cls} rf`} {...ev}>
          {b.f}
        </td>
      </Fragment>
    );
  };

  const YORLIQLAR: { matn: string; q?: boolean }[] = [
    { matn: 'Holat  ·  Sana', q: true },
    { matn: 'Kurs (fan)' },
    { matn: 'Ustoz' },
    { matn: 'Kimga' },
    { matn: 'Dars  ·  Probniy' },
    { matn: "O'quvchi  R · F", q: true },
  ];

  return (
    <div className="dj-varaq" role="region" aria-label={t('Dars jadvali')}>
      <div className="dj-ichki">
        <table className="dj-jadval">
          <colgroup>
            <col style={{ width: KENG.a }} />
            <col style={{ width: KENG.b }} />
            <col style={{ width: KENG.c }} />
            <col style={{ width: KENG.d }} />
            {xonalar.map((x) => (
              <Fragment key={x}>
                <col style={{ width: x === 1 ? KENG.xonaBirinchi : KENG.xona }} />
                <col style={{ width: KENG.xona }} />
              </Fragment>
            ))}
            <col style={{ width: KENG.s }} />
          </colgroup>
          <tbody>
            {/* 1-qator: sarlavha, oy, legenda */}
            <tr className="dj-r1">
              <td className={`dj-ajr ${st(0, CHAP.a)}`} style={sticky(0, CHAP.a)} />
              <td colSpan={3} className={`dj-sarlavha ${st(0, CHAP.b)}`} style={{ ...sticky(0, CHAP.b), background: '#fff' }}>
                {t('Dars jadvali')} · {filial.shortName}
              </td>
              <td colSpan={2} className={`dj-oy ${st(0)}`} style={sticky(0)}>
                <select value={j.oy} onChange={(e) => onOy(e.target.value)} aria-label={t('Oy')}>
                  {oylar.map((o) => (
                    <option key={o.v} value={o.v}>
                      {t(o.nom.split(' ')[0]!)}
                      {o.nom.includes(' ') ? ` ${o.nom.split(' ')[1]}` : ''}
                    </option>
                  ))}
                </select>
              </td>
              <td colSpan={filial.rooms * 2 - 2} className={st(0)} style={{ ...sticky(0), background: '#fff' }}>
                <div className="dj-legenda">
                  <span className="dj-chip teng">●&nbsp; {t('Reja = Fakt')}</span>
                  <span className="dj-chip kam">●&nbsp; {t('Fakt < Reja')}</span>
                  <span className="dj-chip kop">●&nbsp; {t('Fakt > Reja')}</span>
                  <span className="dj-chip rejada">●&nbsp; {t('Rejada (ochilmagan)')}</span>
                </div>
              </td>
              <td className={`dj-ajr ${st(0)}`} style={sticky(0)} />
            </tr>
            {/* 2-qator: O'quvchi (Reja · Fakt) */}
            <tr className="dj-xulosa">
              <td className={`dj-ajr ${st(1, CHAP.a)}`} style={sticky(1, CHAP.a)} />
              <td colSpan={2} className={`dj-yorliq ${st(1, CHAP.b)}`} style={sticky(1, CHAP.b)}>
                {t("O'quvchi (Reja · Fakt)")}
              </td>
              <td className={`dj-jami-rf ${st(1, CHAP.d)}`} style={sticky(1, CHAP.d)}>
                {jami.umumiy.r}&nbsp; · &nbsp;{jami.umumiy.f}
              </td>
              {xonalar.map((x) => (
                <Fragment key={x}>
                  <td className={`dj-r ${st(1)}`} style={sticky(1)}>
                    {jami.xonalar[x]?.r ?? 0}
                  </td>
                  <td className={`dj-f ${st(1)}`} style={sticky(1)}>
                    {jami.xonalar[x]?.f ?? 0}
                  </td>
                </Fragment>
              ))}
              <td className={`dj-ajr ${st(1)}`} style={sticky(1)} />
            </tr>
            {/* 3-qator: Bajarilish */}
            <tr className="dj-xulosa">
              <td className={`dj-ajr ${st(2, CHAP.a)}`} style={sticky(2, CHAP.a)} />
              <td colSpan={2} className={`dj-yorliq ${st(2, CHAP.b)}`} style={sticky(2, CHAP.b)}>
                {t('Bajarilish')}
              </td>
              <td className={`dj-r ${st(2, CHAP.d)}`} style={sticky(2, CHAP.d)}>
                {foizMatn(jami.umumiy.foiz)}
              </td>
              {xonalar.map((x) => (
                <td key={x} colSpan={2} className={`dj-r ${st(2)}`} style={sticky(2)}>
                  {foizMatn(jami.xonalar[x]?.foiz)}
                </td>
              ))}
              <td className={`dj-ajr ${st(2)}`} style={sticky(2)} />
            </tr>
            {/* 4-qator: sarlavha */}
            <tr className="dj-sarlavha-qator">
              <th className={`dj-ajr ${st(3, CHAP.a)}`} style={sticky(3, CHAP.a)} />
              <th className={st(3, CHAP.b)} style={sticky(3, CHAP.b)}>
                {t('Kun')}
              </th>
              <th className={st(3, CHAP.c)} style={sticky(3, CHAP.c)}>
                {t('Vaqt')}
              </th>
              <th className={st(3, CHAP.d)} style={sticky(3, CHAP.d)} />
              {xonalar.map((x) => (
                <th key={x} colSpan={2} className={st(3)} style={sticky(3)}>
                  {t('{n}-xona', { n: x })}
                </th>
              ))}
              <th className={`dj-ajr ${st(3)}`} style={sticky(3)} />
            </tr>

            {KUN_GURUHLARI.map((kg, ki) => (
              <Fragment key={kg.kod}>
                {j.slotlar.map((slotMatn, slot) =>
                  [0, 1, 2, 3, 4, 5].map((q) => (
                    <tr key={`${kg.kod}-${slot}-${q}`} className={q === 5 ? 'dj-oxirgi' : undefined}>
                      <td className="dj-ajr dj-sl" style={{ left: CHAP.a }} />
                      {slot === 0 && q === 0 && (
                        <td rowSpan={36} className={`dj-kun ${kg.kod} dj-sl`} style={{ left: CHAP.b }}>
                          <span>{t(kg.nomi)}</span>
                        </td>
                      )}
                      {q === 0 && (
                        <td rowSpan={6} className="dj-vaqt dj-sl" style={{ left: CHAP.c }}>
                          {slotMatn}
                        </td>
                      )}
                      <td className={`dj-yorliq-ustun dj-sl${YORLIQLAR[q]!.q ? ' q' : ''}`} style={{ left: CHAP.d }}>
                        {t(YORLIQLAR[q]!.matn)}
                      </td>
                      {xonalar.map((x) => blokKatagi(kg.kod, slot, x, q))}
                      <td className="dj-ajr" />
                    </tr>
                  )),
                )}
                <tr className="dj-jami">
                  <td className="dj-ajr dj-sl" style={{ left: CHAP.a }} />
                  <td colSpan={3} className="dj-jami-yorliq dj-sl" style={{ left: CHAP.b }}>
                    {t('Jami')} — {t(kg.nomi)}
                  </td>
                  {xonalar.map((x) => (
                    <Fragment key={x}>
                      <td>{jami.kunlar[kg.kod]?.[x]?.r ?? 0}</td>
                      <td>{jami.kunlar[kg.kod]?.[x]?.f ?? 0}</td>
                    </Fragment>
                  ))}
                  <td className="dj-ajr" />
                </tr>
                {ki === 0 && (
                  <tr className="dj-ajr-qator">
                    <td colSpan={ustunSoni} />
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>

        {/* O'ng panel: Rejadagi guruhlar (hali ochilmagan) */}
        <table className="dj-panel">
          <colgroup>
            {PANEL_KENG.map((w, i) => (
              <col key={i} style={{ width: w }} />
            ))}
          </colgroup>
          <tbody>
            <tr className="dj-panel-sarlavha">
              <td colSpan={8}>{t('Rejadagi guruhlar (hali ochilmagan)')}</td>
            </tr>
            <tr className="dj-panel-izoh">
              <td colSpan={8}>{t('Jadvalda bloklarning «Holat» katagida «Rejada» tanlang — guruh shu ro‘yxatga ochilish sanasi bo‘yicha avtomatik tushadi.')}</td>
            </tr>
            <tr className="dj-panel-bosh">
              <th>{t('Ochilish sanasi')}</th>
              <th>{t('Qoldi (kun)')}</th>
              <th>{t('Kun')}</th>
              <th>{t('Vaqt')}</th>
              <th>{t('Xona')}</th>
              <th>{t('Kurs (fan)')}</th>
              <th>{t('Kimga')}</th>
              <th>{t('Ustoz')}</th>
            </tr>
            {j.rejada.length === 0 ? (
              <tr className="dj-panel-bosh-matn">
                <td colSpan={8}>{t('Hozircha rejadagi guruh yo‘q')}</td>
              </tr>
            ) : (
              j.rejada.map((r) => (
                <tr key={r.groupId} className={`dj-panel-qator${r.qoldi <= 0 ? ' otdi' : r.qoldi <= 7 ? ' yaqin' : ''}`} onClick={() => onPanel(r.groupId)} title={t('kartani ochish')}>
                  <td className="q">{sanaDMY(r.sana)}</td>
                  <td>{r.qoldi}</td>
                  <td>{t(r.kun)}</td>
                  <td>{r.vaqt}</td>
                  <td>{r.xona ? t('{n}-xona', { n: r.xona }) : '—'}</td>
                  <td className="q">{r.kurs ?? '—'}</td>
                  <td>{r.kimga ?? ''}</td>
                  <td>{r.ustoz ?? ''}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function FilialOyna({ filial, onYop, onSaqlandi }: { filial: Filial | null; onYop: () => void; onSaqlandi: (id?: string) => Promise<void> }) {
  const { base } = useCrm();
  const t = useT();
  const [f, setF] = useState({ name: filial?.name ?? '', shortName: filial?.shortName ?? '', rooms: String(filial?.rooms ?? 7) });
  const [xato, setXato] = useState<string | null>(null);
  const yubor = async (e: FormEvent) => {
    e.preventDefault();
    setXato(null);
    try {
      const tana = { name: f.name, shortName: f.shortName, rooms: Number(f.rooms) };
      if (filial) {
        await api.patch(`${base}/talim/filiallar/${filial.id}`, tana);
        await onSaqlandi();
      } else {
        const r = await api.post<{ id: string }>(`${base}/talim/filiallar`, tana);
        await onSaqlandi(r.id);
      }
    } catch (er) {
      setXato(er instanceof ApiError ? t(er.message) : String(er));
    }
  };
  return (
    <Oyna
      sarlavha={filial ? t('Filialni tahrirlash') : t('Yangi filial')}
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
        <span>{t('Filial nomi')}</span>
        <input className="input" required maxLength={120} placeholder={t('Masalan: Stomatologiya filiali')} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
      </label>
      <label className="maydon-blok">
        <span>{t('Jadval sarlavhasidagi qisqa nomi')}</span>
        <input className="input" required maxLength={40} placeholder="Stoma" value={f.shortName} onChange={(e) => setF({ ...f, shortName: e.target.value })} />
      </label>
      <label className="maydon-blok">
        <span>{t('Xonalar soni')}</span>
        <input className="input" type="number" min={1} max={50} required value={f.rooms} onChange={(e) => setF({ ...f, rooms: e.target.value })} />
      </label>
      {xato && <div className="xato-qator">{xato}</div>}
    </Oyna>
  );
}
