import { ArrowDown, ArrowUp, FileSpreadsheet, FileText } from 'lucide-react';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError, fmtSana } from '../../../api';
import { csvYukla, xlsxYukla, type Katak } from '../../../components/qongiroq/eksport';
import { Oyna } from '../../../crm/Oyna';
import { useCrm } from '../../../crm/malumot';
import { sonFmt, type DrillLid, type DrillSorov, type Filtr, type Nomlar } from '../../../crm/talim';
import { useT } from '../../../i18n';

/**
 * Lid hisobotlari sahifasining umumiy qismlari: drill-down konteksti va oynasi,
 * saralanadigan + eksport qilinadigan jadval.
 */

export interface DrillKontekst {
  och: (sarlavha: string, d: DrillSorov) => void;
  nomlar: Nomlar;
}

export const DrillCtx = createContext<DrillKontekst | null>(null);
export function useDrill(): DrillKontekst {
  const k = useContext(DrillCtx);
  if (!k) throw new Error('useDrill — DrillCtx ichida');
  return k;
}

/** Bosiladigan raqam: 0 bo'lsa bosilmaydi. */
export function Son({ qiymat, sarlavha, drill, fmt }: { qiymat: number | null | undefined; sarlavha: string; drill: DrillSorov | null; fmt?: (v: number) => string }) {
  const { och } = useDrill();
  const t = useT();
  const v = qiymat ?? 0;
  const matn = qiymat === null || qiymat === undefined ? '—' : fmt ? fmt(v) : sonFmt(v);
  if (!drill || !v) return <span className="lh-son nol">{matn}</span>;
  return (
    <button type="button" className="lh-son" onClick={() => och(sarlavha, drill)} title={t('Ro‘yxatni ochish')}>
      {matn}
    </button>
  );
}

// ─── Jadval ──────────────────────────────────────────────────────────────────

export interface Ustun<R> {
  kalit: string;
  nom: string;
  /** Saralash va eksport qiymati. */
  qiymat: (r: R) => number | string | null;
  /** Ekrandagi ko'rinishi (bo'lmasa — qiymat). */
  render?: (r: R) => ReactNode;
  ong?: boolean;
  matn?: boolean;
}

export function HisobotJadvali<R>({
  fayl,
  ustunlar,
  qatorlar,
  qatorKlassi,
  jami,
  bosh,
  boshlangichTartib,
}: {
  fayl: string;
  ustunlar: Ustun<R>[];
  qatorlar: R[];
  qatorKlassi?: (r: R) => string | undefined;
  jami?: ReactNode[];
  bosh?: string;
  boshlangichTartib?: { kalit: string; osish: boolean };
}) {
  const t = useT();
  const [tartib, setTartib] = useState<{ kalit: string; osish: boolean } | null>(boshlangichTartib ?? null);
  const saralangan = useMemo(() => {
    if (!tartib) return qatorlar;
    const u = ustunlar.find((x) => x.kalit === tartib.kalit);
    if (!u) return qatorlar;
    return [...qatorlar].sort((a, b) => {
      const x = u.qiymat(a);
      const y = u.qiymat(b);
      if (x === y) return 0;
      if (x === null) return 1;
      if (y === null) return -1;
      const r = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'uz');
      return tartib.osish ? r : -r;
    });
  }, [qatorlar, tartib, ustunlar]);
  if (!qatorlar.length) return <p className="lh-izoh">{bosh ?? t('Bu davrda ma’lumot yo‘q.')}</p>;
  const eksport = (tur: 'xlsx' | 'csv') => {
    const sarlavha = ustunlar.map((u) => u.nom);
    const q: Katak[][] = saralangan.map((r) => ustunlar.map((u) => u.qiymat(r)));
    if (tur === 'xlsx') xlsxYukla(`${fayl}.xlsx`, sarlavha, q);
    else csvYukla(`${fayl}.csv`, sarlavha, q);
  };
  return (
    <>
      <div className="lh-blok-amallar" style={{ justifyContent: 'flex-end' }}>
        <button type="button" className="btn ikkinchi kichik" onClick={() => eksport('xlsx')}>
          <FileSpreadsheet aria-hidden="true" /> Excel
        </button>
        <button type="button" className="btn ikkinchi kichik" onClick={() => eksport('csv')}>
          <FileText aria-hidden="true" /> CSV
        </button>
      </div>
      <div className="lh-jadval-qobiq">
        <table className="lh-jadval">
          <thead>
            <tr>
              {ustunlar.map((u) => (
                <th key={u.kalit} className={u.ong ? 'ong' : undefined} aria-sort={tartib?.kalit === u.kalit ? (tartib.osish ? 'ascending' : 'descending') : 'none'}>
                  <button type="button" onClick={() => setTartib((x) => ({ kalit: u.kalit, osish: x?.kalit === u.kalit ? !x.osish : false }))}>
                    {u.nom}
                    {tartib?.kalit === u.kalit && (tartib.osish ? <ArrowUp aria-hidden="true" /> : <ArrowDown aria-hidden="true" />)}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {saralangan.map((r, i) => (
              <tr key={i} className={qatorKlassi?.(r)}>
                {ustunlar.map((u) => (
                  <td key={u.kalit} className={u.ong ? 'ong' : u.matn ? 'matn' : undefined}>
                    {u.render ? u.render(r) : (u.qiymat(r) ?? '—')}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          {jami && (
            <tfoot>
              <tr>
                {jami.map((j, i) => (
                  <td key={i} className={ustunlar[i]?.ong ? 'ong' : undefined}>
                    {j}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </>
  );
}

// ─── Drill-down oynasi ───────────────────────────────────────────────────────

export function DrillOyna({ sarlavha, sorov, filtr, onYop }: { sarlavha: string; sorov: DrillSorov; filtr: Filtr; onYop: () => void }) {
  const { base } = useCrm();
  const { nomlar } = useDrill();
  const t = useT();
  const [natija, setNatija] = useState<{ jami: number; lidlar: DrillLid[] } | null>(null);
  const [xato, setXato] = useState<string | null>(null);
  useEffect(() => {
    let bekor = false;
    setNatija(null);
    setXato(null);
    api
      .post<{ jami: number; lidlar: DrillLid[] }>(`${base}/talim/drill`, { filtr, drill: { ...sorov, limit: 2000 } })
      .then((r) => !bekor && setNatija(r))
      .catch((e: unknown) => !bekor && setXato(e instanceof ApiError ? t(e.message) : String(e)));
    return () => {
      bekor = true;
    };
  }, [base, filtr, sorov, t]);

  const ustunlar = [
    t('Lid'),
    t('Telefon'),
    t('Holat'),
    t('Operator'),
    t('Sotuvchi'),
    t('Kurs'),
    t('Manba'),
    t('Kampaniya'),
    t('Yaratilgan'),
    t('Keyingi aloqa'),
  ];
  const eksportQatori = (l: DrillLid): Katak[] => [
    l.name,
    l.contactPhone,
    nomlar.bosqich(l.stageId),
    nomlar.seat(l.operator),
    nomlar.seat(l.sotuvchi),
    l.kurs ? nomlar.variant('kurs', l.kurs) : '',
    l.manba ? nomlar.variant('manba', l.manba) : '',
    l.kampaniya,
    fmtSana(l.createdAt),
    l.nextContactAt ? fmtSana(l.nextContactAt) : '',
  ];
  return (
    <Oyna sarlavha={sarlavha} onYop={onYop} keng>
      <div className="lh-drill-bosh">
        <span className="yordam">{natija ? t('{n} ta lid', { n: natija.jami }) : xato ? '' : t('Yuklanmoqda…')}</span>
        {natija && natija.lidlar.length > 0 && (
          <span className="lh-blok-amallar">
            <button type="button" className="btn ikkinchi kichik" onClick={() => xlsxYukla(`${sarlavha}.xlsx`, ustunlar, natija.lidlar.map(eksportQatori))}>
              <FileSpreadsheet aria-hidden="true" /> Excel
            </button>
            <button type="button" className="btn ikkinchi kichik" onClick={() => csvYukla(`${sarlavha}.csv`, ustunlar, natija.lidlar.map(eksportQatori))}>
              <FileText aria-hidden="true" /> CSV
            </button>
          </span>
        )}
      </div>
      {xato && <div className="xato-qator">{xato}</div>}
      {natija && natija.jami > natija.lidlar.length && (
        <p className="lh-izoh">{t('Birinchi {n} tasi ko‘rsatilgan — to‘liq ro‘yxat uchun filtrni toraytiring.', { n: natija.lidlar.length })}</p>
      )}
      {natija && (
        <div className="lh-drill-jadval">
          <table className="lh-jadval">
            <thead>
              <tr>
                {ustunlar.map((u) => (
                  <th key={u}>{u}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {natija.lidlar.map((l) => (
                <tr key={l.id}>
                  <td className="matn">
                    <Link to={`/crm/bitimlar/${l.id}`}>{l.name}</Link>
                  </td>
                  <td>{l.contactPhone ?? '—'}</td>
                  <td>{nomlar.bosqich(l.stageId)}</td>
                  <td>{nomlar.seat(l.operator)}</td>
                  <td>{l.sotuvchi ? nomlar.seat(l.sotuvchi) : '—'}</td>
                  <td>{l.kurs ? nomlar.variant('kurs', l.kurs) : '—'}</td>
                  <td>{l.manba ? nomlar.variant('manba', l.manba) : '—'}</td>
                  <td className="matn">{l.kampaniya ?? '—'}</td>
                  <td>{fmtSana(l.createdAt)}</td>
                  <td>{l.nextContactAt ? fmtSana(l.nextContactAt) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {natija.lidlar.length === 0 && <p className="lh-izoh">{t('Lid topilmadi.')}</p>}
        </div>
      )}
    </Oyna>
  );
}
